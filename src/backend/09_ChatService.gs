/**
 * 09_ChatService.gs
 * Private Client-Admin Live Chat (polling-based with configurable interval)
 * and separate Internal Staff Communication.
 * Enforces explicit participant membership and client isolation on the server.
 */

var ChatService = {
  _assertParticipant: function (user, conversationId) {
    var conv = Repo.findById('Conversations', conversationId);
    if (!conv) throw new Error('NOT_FOUND: Conversation not found.');

    if (user.role === Config.ROLES.CLIENT) {
      if (conv.type !== 'client_admin' || conv.clientId !== user.clientId) {
        Security.audit(user, 'CHAT_ACCESS_DENIED', 'Conversation', conversationId, {}, 'CRITICAL');
        throw new Error('FORBIDDEN: You do not have access to this conversation.');
      }
      var part = Repo.findOne('ConversationParticipants', { conversationId: conversationId, userId: user.id });
      if (!part) {
        throw new Error('FORBIDDEN: You are not a participant in this conversation.');
      }
      return { conv: conv, participant: part };
    }

    // Staff roles
    if (user.role === Config.ROLES.SUPER_ADMIN || user.role === Config.ROLES.ADMIN) {
      var adminPart = Repo.findOne('ConversationParticipants', { conversationId: conversationId, userId: user.id });
      return { conv: conv, participant: adminPart };
    }

    var staffPart = Repo.findOne('ConversationParticipants', { conversationId: conversationId, userId: user.id });
    if (!staffPart && conv.assignedStaffId !== user.id) {
      throw new Error('FORBIDDEN: You are not assigned to this conversation.');
    }
    return { conv: conv, participant: staffPart };
  },

  createOrGetClientConversation: function (user, payload, requestId) {
    var clientId = user.role === Config.ROLES.CLIENT ? user.clientId : payload.clientId;
    Security.assertClientAccess(user, clientId);
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');

    var subject = Utils.cleanString(payload.subject || (client.companyName + ' — Support & Account Chat'), 160);
    var existing = Repo.findOne('Conversations', function (c) {
      return c.type === 'client_admin' && c.clientId === clientId && c.status === 'Open' && (!payload.subject || c.subject === subject);
    });
    if (existing) {
      // Ensure current user is participant
      var p = Repo.findOne('ConversationParticipants', { conversationId: existing.id, userId: user.id });
      if (!p) {
        Repo.insert('ConversationParticipants', {
          conversationId: existing.id,
          userId: user.id,
          role: user.role,
          lastReadAt: Utils.nowIso(),
          muted: 'false',
          status: 'Active'
        }, user.id);
      }
      return existing;
    }

    var conv = Repo.insert('Conversations', {
      type: 'client_admin',
      clientId: clientId,
      projectId: payload.projectId || '',
      subject: subject,
      assignedStaffId: client.assignedStaffId || '',
      status: 'Open',
      lastMessageAt: Utils.nowIso(),
      lastMessagePreview: ''
    }, user.id);

    // Add client user + assigned staff + all Admins as participants
    var participantIds = {};
    participantIds[client.userId] = Config.ROLES.CLIENT;
    if (client.assignedStaffId) participantIds[client.assignedStaffId] = 'Assigned Staff';
    var admins = Repo.findAll('Users', function (u) {
      return u.status === 'Active' && (u.role === Config.ROLES.SUPER_ADMIN || u.role === Config.ROLES.ADMIN);
    });
    for (var i = 0; i < admins.length; i++) {
      participantIds[admins[i].id] = admins[i].role;
    }
    participantIds[user.id] = user.role;

    var pidKeys = Object.keys(participantIds);
    for (var k = 0; k < pidKeys.length; k++) {
      Repo.insert('ConversationParticipants', {
        conversationId: conv.id,
        userId: pidKeys[k],
        role: participantIds[pidKeys[k]],
        lastReadAt: pidKeys[k] === user.id ? Utils.nowIso() : '',
        muted: 'false',
        status: 'Active'
      }, user.id);
    }

    Security.logActivity(user, 'CREATE_CONVERSATION', 'Conversation', conv.id, subject, requestId);
    return conv;
  },

  createInternalConversation: function (user, payload, requestId) {
    if (!Security.isStaff(user)) {
      throw new Error('FORBIDDEN: Only staff can create internal conversations.');
    }
    var subject = Utils.cleanString(payload.subject || 'Internal Staff Thread', 160);
    var conv = Repo.insert('Conversations', {
      type: 'internal_staff',
      clientId: '',
      projectId: payload.projectId || '',
      subject: subject,
      assignedStaffId: user.id,
      status: 'Open',
      lastMessageAt: Utils.nowIso(),
      lastMessagePreview: ''
    }, user.id);

    var memberIds = payload.participantIds || [];
    if (memberIds.indexOf(user.id) === -1) memberIds.push(user.id);
    for (var i = 0; i < memberIds.length; i++) {
      var u = Repo.findById('Users', memberIds[i]);
      if (u && Security.isStaff(u)) {
        Repo.insert('ConversationParticipants', {
          conversationId: conv.id,
          userId: u.id,
          role: u.role,
          lastReadAt: u.id === user.id ? Utils.nowIso() : '',
          muted: 'false',
          status: 'Active'
        }, user.id);
      }
    }
    Security.logActivity(user, 'CREATE_INTERNAL_CHAT', 'Conversation', conv.id, subject, requestId);
    return conv;
  },

  listConversations: function (user, filters) {
    var typeFilter = filters && filters.type ? filters.type : '';
    var search = filters && filters.search ? String(filters.search).toLowerCase() : '';
    var myParts = Repo.findAll('ConversationParticipants', { userId: user.id, status: 'Active' });
    var partByConv = {};
    for (var i = 0; i < myParts.length; i++) {
      partByConv[myParts[i].conversationId] = myParts[i];
    }

    var allConvs = Repo.findAll('Conversations', null, { sortBy: 'lastMessageAt', sortDir: 'desc' });
    var allMsgs = Repo.findAll('Messages');
    var result = [];

    for (var c = 0; c < allConvs.length; c++) {
      var conv = allConvs[c];
      if (user.role === Config.ROLES.CLIENT) {
        if (conv.type !== 'client_admin' || conv.clientId !== user.clientId) continue;
        if (!partByConv[conv.id]) continue;
      } else {
        var isAdmin = user.role === Config.ROLES.SUPER_ADMIN || user.role === Config.ROLES.ADMIN;
        if (!isAdmin && !partByConv[conv.id] && conv.assignedStaffId !== user.id) continue;
      }
      if (typeFilter && conv.type !== typeFilter) continue;
      if (filters && filters.status && conv.status !== filters.status) continue;
      if (search) {
        var hay = (conv.subject + ' ' + conv.lastMessagePreview).toLowerCase();
        if (hay.indexOf(search) === -1) continue;
      }

      var lastReadAt = partByConv[conv.id] ? partByConv[conv.id].lastReadAt : '';
      var unread = 0;
      for (var m = 0; m < allMsgs.length; m++) {
        var msg = allMsgs[m];
        if (msg.conversationId !== conv.id) continue;
        if (user.role === Config.ROLES.CLIENT && msg.isInternalNote === 'true') continue;
        if (msg.senderId !== user.id && (!lastReadAt || msg.createdAt > lastReadAt)) {
          unread++;
        }
      }
      var copy = Object.assign({}, conv);
      copy.unreadCount = unread;
      result.push(copy);
    }
    return result;
  },

  getMessages: function (user, conversationId, sinceTimestamp) {
    ChatService._assertParticipant(user, conversationId);
    var msgs = Repo.findAll('Messages', function (m) {
      if (m.conversationId !== conversationId) return false;
      if (user.role === Config.ROLES.CLIENT && m.isInternalNote === 'true') return false;
      if (sinceTimestamp && m.createdAt <= sinceTimestamp) return false;
      return true;
    }, { sortBy: 'createdAt', sortDir: 'asc' });

    var atts = Repo.findAll('MessageAttachments', { conversationId: conversationId });
    var attsByMsg = {};
    for (var i = 0; i < atts.length; i++) {
      var mid = atts[i].messageId;
      if (!attsByMsg[mid]) attsByMsg[mid] = [];
      attsByMsg[mid].push(atts[i]);
    }

    return msgs.map(function (m) {
      var copy = Object.assign({}, m);
      copy.attachments = attsByMsg[m.id] || [];
      return copy;
    });
  },

  sendMessage: function (user, payload, requestId) {
    var conversationId = payload.conversationId;
    var check = ChatService._assertParticipant(user, conversationId);
    var conv = check.conv;

    var isInternalNote = (payload.isInternalNote === true || payload.isInternalNote === 'true') && Security.isStaff(user);
    var body = Utils.cleanString(payload.body, 4000);
    if (!body && (!payload.attachments || !payload.attachments.length)) {
      throw new Error('VALIDATION_ERROR: Message body or attachment is required.');
    }

    var idempKey = Utils.cleanString(payload.idempotencyKey, 80);
    if (idempKey) {
      var dup = Repo.findOne('Messages', { conversationId: conversationId, idempotencyKey: idempKey });
      if (dup) return { message: dup, deduplicated: true };
    }

    var msg = Repo.insert('Messages', {
      conversationId: conversationId,
      senderId: user.id,
      senderName: user.fullName,
      senderRole: user.role,
      body: body,
      isInternalNote: isInternalNote ? 'true' : 'false',
      idempotencyKey: idempKey,
      status: 'Sent'
    }, user.id);

    var savedAtts = [];
    if (payload.attachments && payload.attachments.length) {
      for (var i = 0; i < payload.attachments.length; i++) {
        var att = payload.attachments[i];
        var up = DriveService.queueUpload({
          clientId: conv.clientId || '',
          entityType: 'ChatMessage',
          entityId: msg.id,
          categoryFolder: conv.clientId ? '10_OTHER_DOCUMENTS' : '07_INTERNAL_DOCUMENTS',
          fileName: att.fileName,
          mimeType: att.mimeType,
          base64Data: att.base64Data
        }, user.id);
        var ma = Repo.insert('MessageAttachments', {
          messageId: msg.id,
          conversationId: conversationId,
          documentId: up.document.id,
          fileName: att.fileName,
          mimeType: att.mimeType,
          fileSize: up.document.fileSize
        }, user.id);
        savedAtts.push(ma);
      }
    }

    if (!isInternalNote) {
      Repo.update('Conversations', conversationId, {
        lastMessageAt: msg.createdAt,
        lastMessagePreview: Utils.cleanString(body || '[Attachment]', 120)
      }, user.id);
    }

    if (check.participant) {
      Repo.update('ConversationParticipants', check.participant.id, { lastReadAt: msg.createdAt }, user.id);
    }

    msg.attachments = savedAtts;
    return { message: msg, deduplicated: false };
  },

  markAsRead: function (user, conversationId) {
    var check = ChatService._assertParticipant(user, conversationId);
    if (check.participant) {
      Repo.update('ConversationParticipants', check.participant.id, { lastReadAt: Utils.nowIso() }, user.id);
    } else if (Security.isStaff(user)) {
      Repo.insert('ConversationParticipants', {
        conversationId: conversationId,
        userId: user.id,
        role: user.role,
        lastReadAt: Utils.nowIso(),
        muted: 'false',
        status: 'Active'
      }, user.id);
    }
    return { readAt: Utils.nowIso() };
  },

  assignOrUpdateConversation: function (user, conversationId, patch, requestId) {
    if (!Security.isStaff(user)) throw new Error('FORBIDDEN: Staff access required.');
    var conv = Repo.findById('Conversations', conversationId);
    if (!conv) throw new Error('NOT_FOUND: Conversation not found.');

    var allowed = {};
    if (patch.assignedStaffId !== undefined) {
      allowed.assignedStaffId = Utils.cleanString(patch.assignedStaffId, 40);
      if (allowed.assignedStaffId) {
        var existingPart = Repo.findOne('ConversationParticipants', { conversationId: conversationId, userId: allowed.assignedStaffId });
        if (!existingPart) {
          Repo.insert('ConversationParticipants', {
            conversationId: conversationId,
            userId: allowed.assignedStaffId,
            role: 'Assigned Staff',
            lastReadAt: '',
            muted: 'false',
            status: 'Active'
          }, user.id);
        }
      }
    }
    if (patch.status && ['Open', 'Archived', 'Closed'].indexOf(patch.status) !== -1) {
      allowed.status = patch.status;
    }
    return Repo.update('Conversations', conversationId, allowed, user.id);
  }
};
