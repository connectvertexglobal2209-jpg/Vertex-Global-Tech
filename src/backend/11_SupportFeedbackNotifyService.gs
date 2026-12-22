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
        var remaining = (typeof MailApp.getRemainingDailyQuota === 'function') ? MailApp.getRemainingDailyQuota() : 100;
        if (remaining > 0) {
          MailApp.sendEmail({
            to: u.email,
            subject: '[' + Config.APP_NAME + '] ' + title,
            body: 'Hello ' + u.fullName + ',\n\n' + message + '\n\nRegards,\n' + Config.APP_NAME + '\n' + Config.CONTACT_PHONE
          });
        } else {
          Repo.update('Notifications', notif.id, { deliveryStatus: 'QuotaQueued' }, 'SYSTEM');
        }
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

var MeetingService = {
  scheduleMeeting: function (user, payload, requestId) {
    var clientId = user.role === Config.ROLES.CLIENT ? user.clientId : payload.clientId;
    Security.assertClientAccess(user, clientId);
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');

    var startMs = Date.parse(payload.startIso || '');
    if (isNaN(startMs)) throw new Error('VALIDATION_ERROR: Valid meeting date and time are required.');
    if (startMs < Date.now() - 60000) throw new Error('VALIDATION_ERROR: Please choose a future date and time.');

    var dur = Math.min(120, Math.max(15, Utils.toNumber(payload.durationMinutes, 30)));
    var endMs = startMs + dur * 60 * 1000;
    var startIso = new Date(startMs).toISOString();
    var endIso = new Date(endMs).toISOString();
    var agenda = Utils.cleanString(payload.agenda, 1000);
    if (!agenda) throw new Error('VALIDATION_ERROR: Meeting agenda / topic is required.');

    var svc = payload.serviceId ? Repo.findById('Services', payload.serviceId) : null;
    var serviceName = svc ? svc.name : Utils.cleanString(payload.serviceName || 'General Consultation', 140);
    var planName = Utils.cleanString(payload.planName || 'Custom', 80);

    return Utils.withLock(function () {
      // Slot clash prevention across all active meetings
      var existing = Repo.findAll('Meetings', { status: 'Scheduled' });
      for (var i = 0; i < existing.length; i++) {
        var mStart = Date.parse(existing[i].startIso);
        var mEnd = Date.parse(existing[i].endIso);
        if (startMs < mEnd && endMs > mStart) {
          throw new Error('SLOT_UNAVAILABLE: This time slot conflicts with another scheduled meeting. Please select another time.');
        }
      }

      var seq = Repo.nextSequence('MEETING');
      var meetingCode = Utils.formatSequenceCode('MTG', seq, 5);
      var summary = Config.APP_NAME + ' Meeting (' + meetingCode + ') — ' + client.companyName + ' [' + serviceName + ']';
      var desc = 'Client: ' + client.primaryContactName + ' (' + client.companyName + ')\nService: ' + serviceName + ' (' + planName + ')\nAgenda: ' + agenda;

      var meetLink = '';
      var calendarEventId = '';
      try {
        if (typeof Calendar !== 'undefined' && Calendar.Events) {
          var ev = Calendar.Events.insert({
            summary: summary,
            description: desc,
            start: { dateTime: startIso },
            end: { dateTime: endIso },
            attendees: [{ email: client.email }, { email: Config.CONTACT_EMAIL }],
            conferenceData: {
              createRequest: {
                requestId: requestId || meetingCode,
                conferenceSolutionKey: { type: 'hangoutsMeet' }
              }
            }
          }, 'primary', { conferenceDataVersion: 1, sendUpdates: 'all' });
          calendarEventId = ev.id || '';
          meetLink = ev.hangoutLink || (ev.conferenceData && ev.conferenceData.entryPoints && ev.conferenceData.entryPoints[0] ? ev.conferenceData.entryPoints[0].uri : '');
        } else if (typeof CalendarApp !== 'undefined') {
          var calEv = CalendarApp.getDefaultCalendar().createEvent(summary, new Date(startMs), new Date(endMs), {
            description: desc,
            guests: client.email + ',' + Config.CONTACT_EMAIL,
            sendInvites: true
          });
          calendarEventId = calEv.getId();
        }
      } catch (e) {
        Utils.logError('MeetingService.calendar', e, requestId);
      }

      if (!meetLink) {
        // Fallback Meet code format when running outside Google Calendar Advanced Service
        var slug = meetingCode.toLowerCase().replace(/[^a-z0-9]/g, '');
        meetLink = 'https://meet.google.com/lookup/' + slug;
      }

      var meeting = Repo.insert('Meetings', {
        meetingCode: meetingCode,
        clientId: client.id,
        clientName: client.primaryContactName,
        companyName: client.companyName,
        clientEmail: client.email,
        serviceId: svc ? svc.id : '',
        serviceName: serviceName,
        planName: planName,
        agenda: agenda,
        startIso: startIso,
        endIso: endIso,
        durationMinutes: dur,
        meetLink: meetLink,
        calendarEventId: calendarEventId,
        status: 'Scheduled'
      }, user.id);

      var timeStr = new Date(startMs).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
      try {
        MailApp.sendEmail({
          to: client.email,
          subject: '[' + Config.APP_NAME + '] Meeting Confirmed: ' + meetingCode + ' (' + timeStr + ' IST)',
          body: 'Hello ' + client.primaryContactName + ',\n\nYour meeting with ' + Config.APP_NAME + ' is confirmed.\n\nCode: ' + meetingCode + '\nDate & Time (IST): ' + timeStr + '\nDuration: ' + dur + ' mins\nService / Plan: ' + serviceName + ' (' + planName + ')\nAgenda: ' + agenda + '\nGoogle Meet Link: ' + meetLink + '\n\nRegards,\n' + Config.APP_NAME
        });
      } catch (e) {}

      NotificationService.notifyAdmins(
        'MEETING_SCHEDULED',
        'New Meeting: ' + meetingCode + ' — ' + client.companyName,
        client.primaryContactName + ' scheduled a ' + dur + 'm meeting on ' + timeStr + ' IST for ' + serviceName + '. Agenda: ' + agenda,
        'Meeting',
        meeting.id
      );
      Security.logActivity(user, 'SCHEDULE_MEETING', 'Meeting', meeting.id, meetingCode + ' at ' + startIso, requestId);
      return meeting;
    });
  },

  listMeetings: function (user) {
    return Repo.findAll('Meetings', function (m) {
      if (user.role === Config.ROLES.CLIENT) return m.clientId === user.clientId;
      return true;
    }, { sortBy: 'startIso', sortDir: 'asc' });
  },

  getBusySlots: function () {
    var nowIso = Utils.nowIso();
    return Repo.findAll('Meetings', function (m) {
      return m.status === 'Scheduled' && m.endIso >= nowIso;
    }).map(function (m) {
      return { startIso: m.startIso, endIso: m.endIso };
    });
  },

  cancelMeeting: function (user, meetingId, requestId) {
    var m = Repo.findById('Meetings', meetingId);
    if (!m) throw new Error('NOT_FOUND: Meeting not found.');
    Security.assertClientAccess(user, m.clientId);
    try {
      if (m.calendarEventId && typeof Calendar !== 'undefined' && Calendar.Events) {
        Calendar.Events.remove('primary', m.calendarEventId);
      }
    } catch (e) {}
    var updated = Repo.update('Meetings', meetingId, { status: 'Cancelled' }, user.id);
    Security.logActivity(user, 'CANCEL_MEETING', 'Meeting', meetingId, m.meetingCode + ' cancelled', requestId);
    return updated;
  },

  saveRecording: function (user, payload, requestId) {
    var m = Repo.findById('Meetings', payload.meetingId);
    if (!m) throw new Error('NOT_FOUND: Meeting not found.');
    Security.assertClientAccess(user, m.clientId);
    var fileName = Utils.cleanString(payload.fileName || (m.meetingCode + '_Recording_' + Date.now() + '.webm'), 160);
    var mimeType = Utils.cleanString(payload.mimeType || 'video/webm', 80);
    var base64Data = String(payload.base64Data || '');
    if (!base64Data) throw new Error('VALIDATION_ERROR: Empty recording data.');
    var res = DriveService.queueUpload({
      clientId: m.clientId,
      entityType: 'MeetingRecording',
      entityId: m.id,
      categoryFolder: '06_MEETING_RECORDINGS',
      fileName: fileName,
      mimeType: mimeType,
      base64Data: base64Data,
      isPrivate: 'false'
    }, user.id);
    Security.audit(user, 'MEETING_RECORDED', 'Meeting', m.id, { documentId: res.document ? res.document.id : '', fileName: fileName }, 'INFO', requestId);
    Security.logActivity(user, 'RECORD_MEETING', 'Meeting', m.id, 'Saved recording for ' + m.meetingCode, requestId);
    return { document: res.document };
  },

  listRecordings: function (user) {
    var docs = Repo.findAll('Documents', function (d) {
      if (d.entityType !== 'MeetingRecording') return false;
      if (user.role === Config.ROLES.CLIENT) return d.clientId === user.clientId;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'desc' });
    return docs.map(function (d) {
      var m = Repo.findById('Meetings', d.entityId) || {};
      var c = Repo.findById('Clients', d.clientId) || {};
      return Object.assign({}, d, {
        meetingCode: m.meetingCode || '',
        serviceName: m.serviceName || '',
        companyName: c.companyName || ''
      });
    });
  },

  deleteRecording: function (user, documentId, requestId) {
    if (!Security.isStaff(user)) {
      throw new Error('FORBIDDEN: Only Admin/Staff can delete meeting recordings.');
    }
    var doc = Repo.findById('Documents', documentId);
    if (!doc || doc.entityType !== 'MeetingRecording') {
      throw new Error('NOT_FOUND: Meeting recording not found.');
    }
    try {
      if (doc.driveFileId && typeof DriveApp !== 'undefined') {
        DriveApp.getFileById(doc.driveFileId).setTrashed(true);
      }
    } catch (e) {}
    Repo.remove('Documents', documentId);
    Security.audit(user, 'MEETING_RECORDING_DELETED', 'Document', documentId, { fileName: doc.fileName, clientId: doc.clientId }, 'WARN', requestId);
    Security.logActivity(user, 'DELETE_RECORDING', 'Document', documentId, 'Deleted recording ' + doc.fileName, requestId);
    return { deleted: true };
  }
};
