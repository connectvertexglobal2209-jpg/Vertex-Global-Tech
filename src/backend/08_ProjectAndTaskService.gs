/**
 * 08_ProjectAndTaskService.gs
 * Project Management, Milestones, Team Members, Tasks, and Task Comments.
 */

var ProjectService = {
  createProjectInternal: function (params, actorId, requestId) {
    var seq = Repo.nextSequence('PROJECT');
    var projectCode = Utils.formatSequenceCode('PRJ', seq, 6);
    var svc = params.serviceId ? Repo.findById('Services', params.serviceId) : null;

    var project = Repo.insert('Projects', {
      projectCode: projectCode,
      clientId: params.clientId,
      quotationId: params.quotationId || '',
      serviceId: params.serviceId || '',
      serviceName: params.serviceName || (svc ? svc.name : 'Custom Project'),
      projectName: Utils.cleanString(params.projectName || projectCode, 180),
      assignedManagerId: params.assignedManagerId || '',
      startDate: params.startDate || Utils.nowIso(),
      expectedDelivery: params.expectedDelivery || Utils.addHoursIso(24 * 30),
      budget: Utils.roundMoney(params.budget),
      progressPercent: 0,
      deliverablesJson: JSON.stringify(params.deliverables || []),
      internalNotes: Utils.cleanString(params.internalNotes || '', 2000),
      status: params.status || 'Planning'
    }, actorId);

    if (params.milestones && params.milestones.length) {
      for (var i = 0; i < params.milestones.length; i++) {
        var m = params.milestones[i];
        Repo.insert('Milestones', {
          projectId: project.id,
          clientId: params.clientId,
          title: Utils.cleanString(typeof m === 'string' ? m : (m.title || 'Milestone ' + (i + 1)), 160),
          description: typeof m === 'object' ? Utils.cleanString(m.description, 500) : '',
          dueDate: (typeof m === 'object' && m.dueDate) ? m.dueDate : '',
          completedAt: '',
          status: 'Pending'
        }, actorId);
      }
    }

    if (params.assignedManagerId) {
      Repo.insert('ProjectMembers', {
        projectId: project.id,
        userId: params.assignedManagerId,
        memberRole: 'Project Manager',
        status: 'Active'
      }, actorId);
    }

    return project;
  },

  createProject: function (user, payload, requestId) {
    if (!payload.clientId || !payload.projectName) {
      throw new Error('VALIDATION_ERROR: clientId and projectName are required.');
    }
    var project = ProjectService.createProjectInternal(payload, user.id, requestId);
    Security.logActivity(user, 'CREATE_PROJECT', 'Project', project.id, project.projectCode + ': ' + project.projectName, requestId);
    return project;
  },

  listProjects: function (user, filters) {
    var projects = Repo.findAll('Projects', function (p) {
      if (user.role === Config.ROLES.CLIENT) return p.clientId === user.clientId;
      if (filters && filters.clientId && p.clientId !== filters.clientId) return false;
      if (filters && filters.status && p.status !== filters.status) return false;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'desc' });

    if (user.role === Config.ROLES.CLIENT) {
      projects = projects.map(function (p) {
        var copy = Object.assign({}, p);
        delete copy.internalNotes;
        return copy;
      });
    }
    return projects;
  },

  getProjectDetail: function (user, projectId) {
    var project = Repo.findById('Projects', projectId);
    if (!project) throw new Error('NOT_FOUND: Project not found.');
    Security.assertClientAccess(user, project.clientId);

    var milestones = Repo.findAll('Milestones', { projectId: projectId });
    var tasks = Repo.findAll('Tasks', { projectId: projectId }, { sortBy: 'createdAt', sortDir: 'desc' });
    var members = Repo.findAll('ProjectMembers', { projectId: projectId, status: 'Active' });
    var docs = Repo.findAll('Documents', { entityType: 'Project', entityId: projectId });

    var copy = Object.assign({}, project);
    if (!Security.isStaff(user)) {
      delete copy.internalNotes;
    }
    return { project: copy, milestones: milestones, tasks: tasks, members: members, documents: docs };
  },

  updateProject: function (user, projectId, patch, requestId) {
    var project = Repo.findById('Projects', projectId);
    if (!project) throw new Error('NOT_FOUND: Project not found.');
    var allowed = {};
    if (patch.status && Config.STATUSES.PROJECT.indexOf(patch.status) !== -1) allowed.status = patch.status;
    if (patch.progressPercent !== undefined) allowed.progressPercent = Math.min(100, Math.max(0, Utils.toNumber(patch.progressPercent, 0)));
    if (patch.assignedManagerId !== undefined) allowed.assignedManagerId = Utils.cleanString(patch.assignedManagerId, 40);
    if (patch.expectedDelivery !== undefined) allowed.expectedDelivery = patch.expectedDelivery;
    if (patch.internalNotes !== undefined) allowed.internalNotes = Utils.cleanString(patch.internalNotes, 2000);
    var updated = Repo.update('Projects', projectId, allowed, user.id);

    // Automation: When project reaches Client Review or Completed (or 100%), auto-generate Final Balance Invoice if any budget remains uninvoiced
    var finalInvoice = null;
    if ((allowed.status === 'Client Review' || allowed.status === 'Completed' || allowed.progressPercent === 100) && Utils.toNumber(project.budget, 0) > 0) {
      try {
        var projInvoices = Repo.findAll('Invoices', { projectId: projectId });
        var alreadyInvoiced = 0;
        for (var i = 0; i < projInvoices.length; i++) {
          alreadyInvoiced += Utils.toNumber(projInvoices[i].totalAmount, 0);
        }
        var remainingGross = Utils.roundMoney(Utils.toNumber(project.budget, 0) - alreadyInvoiced);
        if (remainingGross > 1) {
          // Create final balance invoice (taxRate 0 since budget already includes tax from quotation, or 0%)
          finalInvoice = InvoiceService.createInvoice(user, {
            clientId: project.clientId,
            projectId: projectId,
            quotationId: project.quotationId || '',
            taxRate: 0,
            items: [{
              description: 'Final Balance Payment — ' + project.projectCode + ' (' + project.projectName + ')',
              quantity: 1,
              unitPrice: remainingGross
            }],
            paymentTerms: 'Final Payment — Due Before Handover / Launch'
          }, requestId);
        }
      } catch (e) {
        Utils.logError('ProjectService.updateProject.finalInvoice', e, requestId);
      }
    }

    Security.logActivity(user, 'UPDATE_PROJECT', 'Project', projectId, 'Status: ' + updated.status + ' (' + updated.progressPercent + '%)', requestId);
    var client = Repo.findById('Clients', project.clientId);
    if (client && client.userId) {
      var msg = project.projectName + ' is now ' + updated.status + ' (' + updated.progressPercent + '%).';
      if (finalInvoice) {
        msg += ' Final balance invoice ' + finalInvoice.invoiceNumber + ' (\u20B9' + finalInvoice.totalAmount + ') has been generated — please clear before handover.';
      }
      NotificationService.notifyUser(
        client.userId,
        'PROJECT_UPDATED',
        'Project Update: ' + project.projectCode,
        msg,
        'Project',
        projectId
      );
    }
    return updated;
  },

  updateMilestone: function (user, milestoneId, patch, requestId) {
    var ms = Repo.findById('Milestones', milestoneId);
    if (!ms) throw new Error('NOT_FOUND: Milestone not found.');
    var allowed = {};
    if (patch.status) {
      allowed.status = patch.status;
      if (patch.status === 'Completed') allowed.completedAt = Utils.nowIso();
    }
    if (patch.title) allowed.title = Utils.cleanString(patch.title, 160);
    return Repo.update('Milestones', milestoneId, allowed, user.id);
  }
};

var TaskService = {
  createTask: function (user, payload, requestId) {
    var project = Repo.findById('Projects', payload.projectId);
    if (!project) throw new Error('NOT_FOUND: Project not found.');
    if (!payload.title) throw new Error('VALIDATION_ERROR: Task title is required.');

    var seq = Repo.nextSequence('TASK');
    var taskCode = Utils.formatSequenceCode('TSK', seq, 6);

    var task = Repo.insert('Tasks', {
      taskCode: taskCode,
      projectId: project.id,
      clientId: project.clientId,
      title: Utils.cleanString(payload.title, 180),
      description: Utils.cleanString(payload.description, 2000),
      assignedTo: Utils.cleanString(payload.assignedTo, 40),
      priority: Utils.cleanString(payload.priority || 'Medium', 20),
      dueDate: payload.dueDate || '',
      completedAt: '',
      status: 'To Do'
    }, user.id);

    Security.logActivity(user, 'CREATE_TASK', 'Task', task.id, taskCode + ': ' + task.title, requestId);
    if (task.assignedTo) {
      NotificationService.notifyUser(
        task.assignedTo,
        'TASK_ASSIGNED',
        'New Task Assigned: ' + taskCode,
        task.title + ' (Project: ' + project.projectCode + ')',
        'Task',
        task.id,
        'TSK_' + task.id
      );
    }
    return task;
  },

  listTasks: function (user, filters) {
    var now = Utils.nowIso();
    var list = Repo.findAll('Tasks', function (t) {
      if (user.role === Config.ROLES.CLIENT) return t.clientId === user.clientId;
      if (user.role === Config.ROLES.GENERAL_STAFF && (!filters || !filters.all) && t.assignedTo !== user.id) return false;
      if (filters && filters.projectId && t.projectId !== filters.projectId) return false;
      if (filters && filters.status && t.status !== filters.status) return false;
      if (filters && filters.assignedTo && t.assignedTo !== filters.assignedTo) return false;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'desc' });

    return list.map(function (t) {
      var copy = Object.assign({}, t);
      copy.isOverdue = !!(t.dueDate && t.dueDate < now && t.status !== 'Completed');
      return copy;
    });
  },

  updateTask: function (user, taskId, patch, requestId) {
    var task = Repo.findById('Tasks', taskId);
    if (!task) throw new Error('NOT_FOUND: Task not found.');
    var allowed = {};
    if (patch.status && Config.STATUSES.TASK.indexOf(patch.status) !== -1) {
      allowed.status = patch.status;
      if (patch.status === 'Completed') allowed.completedAt = Utils.nowIso();
    }
    if (patch.assignedTo !== undefined) allowed.assignedTo = Utils.cleanString(patch.assignedTo, 40);
    if (patch.priority) allowed.priority = Utils.cleanString(patch.priority, 20);
    if (patch.dueDate !== undefined) allowed.dueDate = patch.dueDate;
    var updated = Repo.update('Tasks', taskId, allowed, user.id);
    Security.logActivity(user, 'UPDATE_TASK', 'Task', taskId, task.taskCode + ' -> ' + updated.status, requestId);
    return updated;
  },

  addComment: function (user, taskId, commentText, requestId) {
    var task = Repo.findById('Tasks', taskId);
    if (!task) throw new Error('NOT_FOUND: Task not found.');
    if (user.role === Config.ROLES.CLIENT) {
      Security.assertClientAccess(user, task.clientId);
    }
    var body = Utils.cleanString(commentText, 2000);
    if (!body) throw new Error('VALIDATION_ERROR: Comment cannot be empty.');
    return Repo.insert('TaskComments', {
      taskId: taskId,
      userId: user.id,
      authorName: user.fullName,
      comment: body,
      attachmentDocumentId: ''
    }, user.id);
  },

  listComments: function (user, taskId) {
    var task = Repo.findById('Tasks', taskId);
    if (!task) throw new Error('NOT_FOUND: Task not found.');
    if (user.role === Config.ROLES.CLIENT) {
      Security.assertClientAccess(user, task.clientId);
    }
    return Repo.findAll('TaskComments', { taskId: taskId }, { sortBy: 'createdAt', sortDir: 'asc' });
  }
};
