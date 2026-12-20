/**
 * 11_SupportFeedbackNotifyService.gs
 * Support Ticket System, Milestone Feedback & Reviews, and Multi-Channel Notifications.
 */

var SupportService = {
  createTicket: function (user, payload, requestId) {
    var clientId = user.role === Config.ROLES.CLIENT ? user.clientId : payload.clientId;
    Security.assertClientAccess(user, clientId);
    var subject = Utils.cleanString(payload.subject, 180);
    var description = Utils.cleanString(payload.description, 4000);
    if (!subject || !description) throw new Error('VALIDATION_ERROR: Subject and description are required.');

    var seq = Repo.nextSequence('TICKET');
    var ticketCode = Utils.formatSequenceCode('TKT', seq, 6);

    var ticket = Repo.insert('SupportTickets', {
      ticketCode: ticketCode,
      clientId: clientId,
      category: Utils.cleanString(payload.category || 'Technical', 60),
      priority: Utils.cleanString(payload.priority || 'Medium', 30),
      subject: subject,
      description: description,
      assignedStaffId: '',
      status: 'Open',
      resolvedAt: ''
    }, user.id);

    var docId = '';
    if (payload.attachment && payload.attachment.base64Data) {
      var up = DriveService.queueUpload({
        clientId: clientId,
        entityType: 'SupportTicket',
        entityId: ticket.id,
        categoryFolder: '09_SUPPORT_ATTACHMENTS',
        fileName: payload.attachment.fileName,
        mimeType: payload.attachment.mimeType,
        base64Data: payload.attachment.base64Data
      }, user.id);
      docId = up.document.id;
    }

    Repo.insert('SupportMessages', {
      ticketId: ticket.id,
      senderId: user.id,
      senderName: user.fullName,
      senderRole: user.role,
      body: description,
      attachmentDocumentId: docId,
      isInternal: 'false'
    }, user.id);

    Security.logActivity(user, 'CREATE_TICKET', 'SupportTicket', ticket.id, ticketCode + ': ' + subject, requestId);
    NotificationService.notifyAdmins(
      'NEW_SUPPORT_TICKET',
      'New Support Ticket: ' + ticketCode,
      subject + ' (Priority: ' + ticket.priority + ')',
      'SupportTicket',
      ticket.id
    );
    return ticket;
  },

  listTickets: function (user, filters) {
    return Repo.findAll('SupportTickets', function (t) {
      if (user.role === Config.ROLES.CLIENT && t.clientId !== user.clientId) return false;
      if (filters && filters.status && t.status !== filters.status) return false;
      if (filters && filters.clientId && t.clientId !== filters.clientId) return false;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'desc' });
  },

  getTicketDetail: function (user, ticketId) {
    var ticket = Repo.findById('SupportTickets', ticketId);
    if (!ticket) throw new Error('NOT_FOUND: Ticket not found.');
    Security.assertClientAccess(user, ticket.clientId);
    var messages = Repo.findAll('SupportMessages', function (m) {
      if (m.ticketId !== ticketId) return false;
      if (user.role === Config.ROLES.CLIENT && m.isInternal === 'true') return false;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'asc' });
    return { ticket: ticket, messages: messages };
  },

  replyTicket: function (user, ticketId, payload, requestId) {
    var ticket = Repo.findById('SupportTickets', ticketId);
    if (!ticket) throw new Error('NOT_FOUND: Ticket not found.');
    Security.assertClientAccess(user, ticket.clientId);

    var body = Utils.cleanString(payload.body, 4000);
    if (!body) throw new Error('VALIDATION_ERROR: Reply message cannot be empty.');
    var isInternal = (payload.isInternal === true || payload.isInternal === 'true') && Security.isStaff(user);

    var msg = Repo.insert('SupportMessages', {
      ticketId: ticketId,
      senderId: user.id,
      senderName: user.fullName,
      senderRole: user.role,
      body: body,
      attachmentDocumentId: '',
      isInternal: isInternal ? 'true' : 'false'
    }, user.id);

    if (!isInternal) {
      var nextStatus = user.role === Config.ROLES.CLIENT ? 'In Progress' : 'Waiting for Client';
      Repo.update('SupportTickets', ticketId, { status: nextStatus }, user.id);
      if (Security.isStaff(user)) {
        var client = Repo.findById('Clients', ticket.clientId);
        if (client && client.userId) {
          NotificationService.notifyUser(client.userId, 'SUPPORT_REPLY', 'Reply on ' + ticket.ticketCode, body.substring(0, 120), 'SupportTicket', ticketId);
        }
      }
    }
    return msg;
  },

  updateTicketStatus: function (user, ticketId, patch, requestId) {
    var ticket = Repo.findById('SupportTickets', ticketId);
    if (!ticket) throw new Error('NOT_FOUND: Ticket not found.');
    Security.assertClientAccess(user, ticket.clientId);

    var allowed = {};
    if (patch.status && Config.STATUSES.SUPPORT.indexOf(patch.status) !== -1) {
      allowed.status = patch.status;
      if (patch.status === 'Resolved' || patch.status === 'Closed') allowed.resolvedAt = Utils.nowIso();
    }
    if (Security.isStaff(user) && patch.assignedStaffId !== undefined) {
      allowed.assignedStaffId = Utils.cleanString(patch.assignedStaffId, 40);
    }
    return Repo.update('SupportTickets', ticketId, allowed, user.id);
  }
};

var FeedbackService = {
  submitFeedback: function (user, payload, requestId) {
    var clientId = user.role === Config.ROLES.CLIENT ? user.clientId : payload.clientId;
    Security.assertClientAccess(user, clientId);

    var overall = Math.min(5, Math.max(1, Utils.toNumber(payload.overallRating, 5)));
    var fb = Repo.insert('Feedback', {
      clientId: clientId,
      milestoneTrigger: Utils.cleanString(payload.milestoneTrigger || 'General', 80),
      entityType: Utils.cleanString(payload.entityType, 60),
      entityId: Utils.cleanString(payload.entityId, 60),
      overallRating: overall,
      serviceRating: Math.min(5, Math.max(1, Utils.toNumber(payload.serviceRating, overall))),
      communicationRating: Math.min(5, Math.max(1, Utils.toNumber(payload.communicationRating, overall))),
      deliveryRating: Math.min(5, Math.max(1, Utils.toNumber(payload.deliveryRating, overall))),
      valueRating: Math.min(5, Math.max(1, Utils.toNumber(payload.valueRating, overall))),
      comments: Utils.cleanString(payload.comments, 2000),
      suggestions: Utils.cleanString(payload.suggestions, 2000),
      attachmentDocumentId: '',
      testimonialConsent: payload.testimonialConsent ? 'true' : 'false',
      testimonialApproved: 'false',
      assignedStaffId: '',
      adminResponse: '',
      status: overall <= 2 ? 'Escalated' : 'Submitted'
    }, user.id);

    if (overall <= 2) {
      NotificationService.notifyAdmins(
        'NEGATIVE_FEEDBACK',
        'Low Rating Escalation (' + overall + '/5)',
        'Client submitted low rating feedback requiring admin review.',
        'Feedback',
        fb.id
      );
    }
    Security.logActivity(user, 'SUBMIT_FEEDBACK', 'Feedback', fb.id, 'Rating: ' + overall + '/5', requestId);
    return fb;
  },

  listFeedback: function (user) {
    return Repo.findAll('Feedback', function (f) {
      if (user.role === Config.ROLES.CLIENT) return f.clientId === user.clientId;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'desc' });
  },

  respondFeedback: function (user, feedbackId, payload) {
    var fb = Repo.findById('Feedback', feedbackId);
    if (!fb) throw new Error('NOT_FOUND: Feedback not found.');
    var patch = {};
    if (payload.adminResponse !== undefined) patch.adminResponse = Utils.cleanString(payload.adminResponse, 2000);
    if (payload.status) patch.status = Utils.cleanString(payload.status, 40);
    if (payload.testimonialApproved !== undefined) {
      // Only allow approval if client gave explicit consent
      if (payload.testimonialApproved && fb.testimonialConsent !== 'true') {
        throw new Error('VALIDATION_ERROR: Cannot approve testimonial without explicit client consent.');
      }
      patch.testimonialApproved = payload.testimonialApproved ? 'true' : 'false';
    }
    return Repo.update('Feedback', feedbackId, patch, user.id);
  }
};

var NotificationService = {
  notifyUser: function (userId, type, title, message, entityType, entityId, dedupeKey) {
    if (!userId) return null;
    if (dedupeKey) {
      var dup = Repo.findOne('Notifications', { userId: userId, dedupeKey: dedupeKey });
      if (dup) return dup;
    }

    var notif = Repo.insert('Notifications', {
      userId: userId,
      type: type,
      title: Utils.cleanString(title, 180),
      message: Utils.cleanString(message, 1000),
      entityType: entityType || '',
      entityId: entityId || '',
      channel: 'in_app+email',
      deliveryStatus: 'Sent',
      isRead: 'false',
      readAt: '',
      dedupeKey: dedupeKey || ''
    }, 'SYSTEM');

    try {
      var u = Repo.findById('Users', userId);
      if (u && u.email && Utils.isValidEmail(u.email)) {
        MailApp.sendEmail({
          to: u.email,
          subject: '[' + Config.APP_NAME + '] ' + title,
          body: 'Hello ' + u.fullName + ',\n\n' + message + '\n\nRegards,\n' + Config.APP_NAME + '\n' + Config.CONTACT_PHONE
        });
      }
    } catch (e) {
      Repo.update('Notifications', notif.id, { deliveryStatus: 'EmailFailed' }, 'SYSTEM');
    }
    return notif;
  },

  notifyAdmins: function (type, title, message, entityType, entityId) {
    var admins = Repo.findAll('Users', function (u) {
      return u.status === 'Active' && (u.role === Config.ROLES.SUPER_ADMIN || u.role === Config.ROLES.ADMIN);
    });
    for (var i = 0; i < admins.length; i++) {
      NotificationService.notifyUser(admins[i].id, type, title, message, entityType, entityId);
    }
  },

  listMyNotifications: function (user) {
    return Repo.findAll('Notifications', { userId: user.id }, { sortBy: 'createdAt', sortDir: 'desc' });
  },

  markRead: function (user, notificationId) {
    var n = Repo.findById('Notifications', notificationId);
    if (!n || n.userId !== user.id) throw new Error('FORBIDDEN: Notification access denied.');
    return Repo.update('Notifications', notificationId, { isRead: 'true', readAt: Utils.nowIso() }, user.id);
  },

  broadcastFromAdmin: function (user, payload, requestId) {
    var title = Utils.cleanString(payload.title, 180);
    var message = Utils.cleanString(payload.message, 1500);
    var type = Utils.cleanString(payload.type || 'OFFER', 40);
    var target = payload.target || 'all_clients'; // 'all_clients' | 'active_clients' | specific clientId
    var sendEmail = payload.sendEmail !== false && payload.sendEmail !== 'false';
    if (!title || !message) {
      throw new Error('VALIDATION_ERROR: Notification title and message are required.');
    }

    var clients = Repo.findAll('Clients', function (c) {
      if (target === 'active_clients') return c.status === 'Active';
      if (target !== 'all_clients') return c.id === target;
      return true;
    });

    var sentCount = 0;
    for (var i = 0; i < clients.length; i++) {
      var cl = clients[i];
      if (!cl.userId) continue;
      var notif = Repo.insert('Notifications', {
        userId: cl.userId,
        type: type,
        title: title,
        message: message,
        entityType: 'Broadcast',
        entityId: requestId,
        channel: sendEmail ? 'in_app+email' : 'in_app',
        deliveryStatus: 'Sent',
        isRead: 'false',
        readAt: '',
        dedupeKey: ''
      }, user.id);
      sentCount++;
      if (sendEmail && cl.email && Utils.isValidEmail(cl.email)) {
        try {
          MailApp.sendEmail({
            to: cl.email,
            subject: '[' + Config.APP_NAME + '] ' + title,
            body: 'Hello ' + cl.primaryContactName + ',\n\n' + message + '\n\nRegards,\n' + Config.APP_NAME + '\n' + Config.WEBSITE_URL + '\n' + Config.CONTACT_PHONE
          });
        } catch (e) {
          Repo.update('Notifications', notif.id, { deliveryStatus: 'EmailFailed' }, 'SYSTEM');
        }
      }
    }

    if (payload.showOnPublicBanner) {
      SettingsService.updateSettings(user, { public_offer_banner: title + ' — ' + message }, requestId);
    }

    Security.audit(user, 'ADMIN_NOTIFICATION_BROADCAST', 'Notification', requestId, { type: type, target: target, sentCount: sentCount }, 'INFO', requestId);
    Security.logActivity(user, 'BROADCAST_NOTIFICATION', 'Notification', requestId, title + ' (sent to ' + sentCount + ' clients)', requestId);
    return { sentCount: sentCount };
  }
};
