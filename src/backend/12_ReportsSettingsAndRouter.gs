/**
 * 12_ReportsSettingsAndRouter.gs
 * Database-backed Dashboards, Reports & CSV Export, System Settings, Backup,
 * Maintenance Jobs, and Unified Server-Side Router (doGet / doPost / apiCall).
 */

var DashboardService = {
  getAdminDashboard: function (user) {
    var clients = Repo.findAll('Clients');
    var inquiries = Repo.findAll('Inquiries');
    var quotations = Repo.findAll('Quotations');
    var projects = Repo.findAll('Projects');
    var tasks = Repo.findAll('Tasks');
    var invoices = Repo.findAll('Invoices');
    var payments = Repo.findAll('Payments');
    var tickets = Repo.findAll('SupportTickets');
    var feedback = Repo.findAll('Feedback');
    var activities = Repo.findAll('ActivityLogs', null, { sortBy: 'createdAt', sortDir: 'desc' }).slice(0, 15);
    var convs = ChatService.listConversations(user, {});

    var thirtyDaysAgo = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
    var totalInvoiced = 0;
    var outstanding = 0;
    for (var i = 0; i < invoices.length; i++) {
      totalInvoiced += Utils.toNumber(invoices[i].totalAmount, 0);
      outstanding += Utils.toNumber(invoices[i].balanceAmount, 0);
    }
    var paymentsReceived = 0;
    var monthlyRevenueMap = {};
    for (var p = 0; p < payments.length; p++) {
      if (payments[p].status === 'Paid') {
        var amt = Utils.toNumber(payments[p].amount, 0);
        paymentsReceived += amt;
        var ym = String(payments[p].paymentDate || payments[p].createdAt).substring(0, 7);
        monthlyRevenueMap[ym] = Utils.roundMoney((monthlyRevenueMap[ym] || 0) + amt);
      }
    }

    var unreadMessages = 0;
    for (var c = 0; c < convs.length; c++) {
      unreadMessages += Utils.toNumber(convs[c].unreadCount, 0);
    }

    var projectStatusCounts = {};
    var serviceRevenueMap = {};
    for (var pr = 0; pr < projects.length; pr++) {
      var st = projects[pr].status || 'Planning';
      projectStatusCounts[st] = (projectStatusCounts[st] || 0) + 1;
      var sName = projects[pr].serviceName || 'Other';
      serviceRevenueMap[sName] = Utils.roundMoney((serviceRevenueMap[sName] || 0) + Utils.toNumber(projects[pr].budget, 0));
    }

    return {
      kpis: {
        totalClients: clients.length,
        activeClients: clients.filter(function (x) { return x.status === 'Active'; }).length,
        newRegistrations: clients.filter(function (x) { return x.createdAt >= thirtyDaysAgo; }).length,
        pendingInquiries: inquiries.filter(function (x) { return ['New', 'Under Review', 'Contacted', 'Quotation Pending'].indexOf(x.status) !== -1; }).length,
        openQuotations: quotations.filter(function (x) { return ['Draft', 'Sent', 'Viewed', 'Changes Requested'].indexOf(x.status) !== -1; }).length,
        activeProjects: projects.filter(function (x) { return ['Planning', 'In Progress', 'Client Review', 'Revision'].indexOf(x.status) !== -1; }).length,
        completedProjects: projects.filter(function (x) { return x.status === 'Completed'; }).length,
        pendingTasks: tasks.filter(function (x) { return x.status !== 'Completed'; }).length,
        totalInvoiced: Utils.roundMoney(totalInvoiced),
        paymentsReceived: Utils.roundMoney(paymentsReceived),
        outstandingPayments: Utils.roundMoney(outstanding),
        unreadMessages: unreadMessages,
        openSupportTickets: tickets.filter(function (x) { return ['Open', 'Assigned', 'In Progress', 'Waiting for Client'].indexOf(x.status) !== -1; }).length,
        pendingFeedback: feedback.filter(function (x) { return x.status === 'Submitted' || x.status === 'Escalated'; }).length
      },
      charts: {
        monthlyRevenue: monthlyRevenueMap,
        serviceRevenue: serviceRevenueMap,
        projectStatus: projectStatusCounts
      },
      recentActivities: activities
    };
  },

  getClientDashboard: function (user) {
    var detail = ClientService.getClientDetail(user, user.clientId);
    var convs = ChatService.listConversations(user, { type: 'client_admin' });
    var unreadMessages = 0;
    for (var i = 0; i < convs.length; i++) unreadMessages += Utils.toNumber(convs[i].unreadCount, 0);

    var outstanding = 0;
    for (var j = 0; j < detail.invoices.length; j++) {
      outstanding += Utils.toNumber(detail.invoices[j].balanceAmount, 0);
    }

    return {
      client: detail.client,
      profile: detail.profile,
      activeAgreement: detail.agreements.length ? detail.agreements[0] : null,
      kpis: {
        activeProjects: detail.projects.filter(function (p) { return p.status !== 'Completed' && p.status !== 'Cancelled'; }).length,
        pendingQuotations: detail.quotations.filter(function (q) { return q.status === 'Sent' || q.status === 'Viewed'; }).length,
        openInquiries: detail.inquiries.filter(function (x) { return x.status !== 'Closed' && x.status !== 'Rejected' && x.status !== 'Converted'; }).length,
        outstandingBalance: Utils.roundMoney(outstanding),
        unreadMessages: unreadMessages,
        openTickets: detail.tickets.filter(function (t) { return t.status !== 'Closed' && t.status !== 'Resolved'; }).length
      },
      recentProjects: detail.projects.slice(0, 5),
      recentInvoices: detail.invoices.slice(0, 5)
    };
  }
};

var ReportService = {
  generateReport: function (user, reportType, filters) {
    var from = filters && filters.fromDate ? filters.fromDate : '';
    var to = filters && filters.toDate ? filters.toDate : '';
    var inRange = function (iso) {
      if (!iso) return true;
      var d = String(iso).substring(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    };

    var rows = [];
    switch (reportType) {
      case 'clients':
        rows = Repo.findAll('Clients', function (r) { return inRange(r.createdAt); });
        break;
      case 'inquiries':
        rows = Repo.findAll('Inquiries', function (r) { return inRange(r.createdAt); });
        break;
      case 'quotations':
        rows = Repo.findAll('Quotations', function (r) { return inRange(r.createdAt); });
        break;
      case 'projects':
        rows = Repo.findAll('Projects', function (r) { return inRange(r.createdAt); });
        break;
      case 'invoices':
      case 'outstanding_invoices':
        rows = Repo.findAll('Invoices', function (r) {
          if (!inRange(r.createdAt)) return false;
          return reportType === 'outstanding_invoices' ? Utils.toNumber(r.balanceAmount, 0) > 0 : true;
        });
        break;
      case 'payments':
        rows = Repo.findAll('Payments', function (r) { return inRange(r.createdAt); });
        break;
      case 'feedback':
        rows = Repo.findAll('Feedback', function (r) { return inRange(r.createdAt); });
        break;
      case 'support':
        rows = Repo.findAll('SupportTickets', function (r) { return inRange(r.createdAt); });
        break;
      case 'drive_uploads':
        rows = Repo.findAll('UploadJobs', function (r) { return inRange(r.createdAt); }).map(function (j) {
          var copy = Object.assign({}, j);
          delete copy.base64Payload;
          return copy;
        });
        break;
      default:
        rows = Repo.findAll('ActivityLogs', function (r) { return inRange(r.createdAt); });
    }
    return { reportType: reportType, count: rows.length, rows: rows };
  }
};

var SettingsService = {
  getPublicConfig: function () {
    var settings = Repo.findAll('SystemSettings', { isSecret: 'false' });
    var map = {};
    for (var i = 0; i < settings.length; i++) {
      map[settings[i].settingKey] = settings[i].settingValue;
    }
    var testimonials = Repo.findAll('Feedback', { testimonialConsent: 'true', testimonialApproved: 'true' }).map(function (f) {
      var c = Repo.findById('Clients', f.clientId);
      return {
        companyName: c ? c.companyName : 'Verified Client',
        overallRating: f.overallRating,
        comments: f.comments,
        createdAt: f.createdAt
      };
    });
    return {
      company: {
        name: map.company_name || Config.APP_NAME,
        tagline: map.company_tagline || Config.TAGLINE,
        phone: (map.company_phone && String(map.company_phone).indexOf('#') !== 0) ? map.company_phone : Config.CONTACT_PHONE,
        email: map.company_email || Config.CONTACT_EMAIL,
        website: map.company_website || Config.WEBSITE_URL,
        offerBanner: map.public_offer_banner || '',
        upiId: map.company_upi_id || '',
        currencySymbol: map.currency_symbol || Config.CURRENCY_SYMBOL,
        chatPollIntervalMs: Utils.toNumber(map.chat_poll_interval_ms, 8000)
      },
      services: CatalogService.listServices(false),
      testimonials: testimonials
    };
  },

  getAdminSettings: function (user) {
    return Repo.findAll('SystemSettings');
  },

  updateSettings: function (user, updates, requestId) {
    var keys = Object.keys(updates || {});
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var existing = Repo.findOne('SystemSettings', { settingKey: k });
      if (existing) {
        Repo.update('SystemSettings', existing.id, { settingValue: String(updates[k]) }, user.id);
      } else {
        Repo.insert('SystemSettings', {
          settingKey: k,
          settingValue: String(updates[k]),
          category: 'General',
          isSecret: 'false',
          description: ''
        }, user.id);
      }
    }
    Security.audit(user, 'SETTINGS_UPDATED', 'SystemSettings', 'BATCH', { keys: keys }, 'INFO', requestId);
    return SettingsService.getAdminSettings(user);
  },

  listStaffUsers: function () {
    return Repo.findAll('Users', function (u) {
      return u.role !== Config.ROLES.CLIENT;
    }).map(function (u) {
      return {
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        phone: u.phone,
        status: u.status,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt
      };
    });
  },

  createStaffUser: function (user, payload, requestId) {
    var email = Utils.cleanString(payload.email, 160).toLowerCase();
    var fullName = Utils.cleanString(payload.fullName, 120);
    var role = payload.role;
    var password = String(payload.password || '');
    if (!Utils.isValidEmail(email) || !fullName || Config.STAFF_ROLES.indexOf(role) === -1 || password.length < 8) {
      throw new Error('VALIDATION_ERROR: Valid email, full name, staff role, and password (8+ chars) are required.');
    }
    var dup = Repo.findOne('Users', function (u) { return String(u.email).toLowerCase() === email; });
    if (dup) throw new Error('DUPLICATE_USER: Email already exists.');

    var salt = Utils.generateId('SLT');
    var hash = Security.hashPassword(password, salt);
    var created = Repo.insert('Users', {
      email: email,
      passwordHash: hash,
      passwordSalt: salt,
      fullName: fullName,
      role: role,
      clientId: '',
      phone: Utils.normalizePhone(payload.phone),
      status: 'Active',
      lastLoginAt: ''
    }, user.id);
    Security.audit(user, 'STAFF_USER_CREATED', 'User', created.id, { email: email, role: role }, 'INFO', requestId);
    return { id: created.id, email: created.email, fullName: created.fullName, role: created.role, status: created.status };
  },

  updateStaffUser: function (user, targetUserId, patch, requestId) {
    var target = Repo.findById('Users', targetUserId);
    if (!target) throw new Error('NOT_FOUND: User not found.');
    var allowed = {};
    if (patch.role && Config.STAFF_ROLES.indexOf(patch.role) !== -1) allowed.role = patch.role;
    if (patch.status && ['Active', 'Suspended', 'Inactive'].indexOf(patch.status) !== -1) allowed.status = patch.status;
    if (patch.fullName) allowed.fullName = Utils.cleanString(patch.fullName, 120);
    var updated = Repo.update('Users', targetUserId, allowed, user.id);
    if (allowed.status && allowed.status !== 'Active') {
      Security.revokeAllUserSessions(targetUserId, user.id);
    }
    Security.audit(user, 'STAFF_USER_UPDATED', 'User', targetUserId, allowed, 'INFO', requestId);
    return { id: updated.id, email: updated.email, fullName: updated.fullName, role: updated.role, status: updated.status };
  },

  deleteStaffUser: function (user, targetUserId, requestId) {
    if (targetUserId === user.id) {
      throw new Error('VALIDATION_ERROR: You cannot delete your own active account.');
    }
    var target = Repo.findById('Users', targetUserId);
    if (!target || target.role === Config.ROLES.CLIENT) {
      throw new Error('NOT_FOUND: Staff user not found.');
    }
    if (target.role === Config.ROLES.SUPER_ADMIN) {
      var supers = Repo.findAll('Users', { role: Config.ROLES.SUPER_ADMIN, status: 'Active' });
      if (supers.length <= 1) {
        throw new Error('VALIDATION_ERROR: Cannot delete the last active Super Admin.');
      }
    }
    Security.revokeAllUserSessions(targetUserId, user.id);
    Repo.remove('Users', targetUserId);
    Security.audit(user, 'STAFF_USER_DELETED', 'User', targetUserId, { email: target.email, role: target.role }, 'CRITICAL', requestId);
    Security.logActivity(user, 'DELETE_STAFF', 'User', targetUserId, 'Deleted staff user ' + target.email, requestId);
    return { deleted: true };
  },

  createBackup: function (user, requestId) {
    var snapshot = { exportedAt: Utils.nowIso(), exportedBy: user.email, tables: {} };
    var names = Object.keys(Config.SCHEMA);
    for (var i = 0; i < names.length; i++) {
      var t = names[i];
      if (t === 'Sessions') continue;
      snapshot.tables[t] = Repo.findAll(t);
    }
    var jsonStr = JSON.stringify(snapshot);
    var bytes = Utilities.newBlob(jsonStr, 'application/json', 'VGT_BACKUP_' + Utils.nowIso().substring(0, 10) + '.json').getBytes();
    var up = DriveService.queueUpload({
      clientId: '',
      entityType: 'SystemBackup',
      entityId: requestId,
      categoryFolder: '08_SYSTEM_EXPORTS',
      fileName: 'VGT_BACKUP_' + Utils.nowIso().replace(/[:.]/g, '-') + '.json',
      mimeType: 'application/json',
      base64Data: Utilities.base64Encode(bytes)
    }, user.id);
    Security.audit(user, 'SYSTEM_BACKUP_CREATED', 'Document', up.document.id, { size: bytes.length }, 'INFO', requestId);
    return up.document;
  }
};

function runMaintenanceJobs() {
  var results = {
    uploads: null,
    expiredSessionsCleaned: 0,
    paymentReminders: { totalPending: 0, sentCount: 0 },
    dailyBackup: null
  };
  try {
    results.uploads = DriveService.processPendingUploadJobs();
  } catch (e) {
    results.uploads = { error: e.message || String(e) };
  }
  try {
    results.paymentReminders = InvoiceService.sendAllPendingReminders(null, 'MAINT_REM', true);
  } catch (e) {}
  try {
    var sysUser = { id: 'SYSTEM', email: 'system@vertexglobaltech.in', fullName: 'Automated Maintenance', role: 'Super Admin' };
    results.dailyBackup = SettingsService.createBackup(sysUser, 'MAINT_BACKUP');
  } catch (e) {
    results.dailyBackup = { error: e.message || String(e) };
  }
  var now = Utils.nowIso();
  var sessions = Repo.findAll('Sessions', { revoked: 'false' });
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].expiresAt && sessions[i].expiresAt < now) {
      Repo.update('Sessions', sessions[i].id, { revoked: 'true' }, 'SYSTEM');
      results.expiredSessionsCleaned++;
    }
  }
  results.logsTrimmed = 0;
  try {
    ['ActivityLogs', 'AuditLogs'].forEach(function (tbl) {
      var sh = Repo._getSheet(tbl);
      var last = sh.getLastRow();
      var maxKeep = 300;
      if (last > maxKeep + 1) {
        var delCount = last - maxKeep - 1;
        sh.deleteRows(2, delCount);
        Repo.clearCache(tbl);
        results.logsTrimmed += delCount;
      }
    });
  } catch (e) {}
  return results;
}

function _createIndexTemplate() {
  var candidates = ['frontend/Index', 'Index', 'index'];
  for (var i = 0; i < candidates.length; i++) {
    try {
      return HtmlService.createTemplateFromFile(candidates[i]);
    } catch (e) {}
  }
  throw new Error('No HTML file named Index or index was found.');
}

function doGet(e) {
  Repo.seedInitialData();
  var tpl = _createIndexTemplate();
  return tpl.evaluate()
    .setTitle(Config.APP_NAME + ' — ' + Config.TAGLINE)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(filename) {
  try {
    return HtmlService.createHtmlOutputFromFile(filename).getContent();
  } catch (e) {
    var shortName = String(filename || '').replace(/^frontend\//, '');
    return HtmlService.createHtmlOutputFromFile(shortName).getContent();
  }
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'INVALID_JSON' })).setMimeType(ContentService.MimeType.JSON);
  }
  var res = apiCall(body.action, body.payload || {}, body.token || '');
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

function apiCall(action, payload, token) {
  var requestId = Utils.generateRequestId();
  payload = payload || {};
  try {
    Repo.seedInitialData();
    var data;
    switch (action) {
      // Public endpoints
      case 'public.getConfig':
        data = SettingsService.getPublicConfig();
        break;
      case 'auth.login':
        data = AuthService.login(payload.email, payload.password, payload.userAgent, requestId, payload.otpCode);
        break;
      case 'auth.logout':
        data = AuthService.logout(token, requestId);
        break;
      case 'auth.getSession':
        data = AuthService.getSessionInfo(token);
        break;
      case 'auth.requestReset':
        data = AuthService.requestPasswordReset(payload.email, requestId);
        break;
      case 'auth.resetPassword':
        data = AuthService.resetPassword(payload.email, payload.resetToken, payload.newPassword, requestId);
        break;
      case 'client.register':
        data = ClientService.registerClient(payload, payload.userAgent, requestId);
        break;

      // Authenticated endpoints
      case 'auth.changePassword': {
        var u0 = Security.requireAuth(token);
        data = AuthService.changePassword(u0, payload.currentPassword, payload.newPassword, requestId);
        break;
      }
      case 'agreement.getActive': {
        Security.requireAuth(token);
        data = AgreementService.getActiveVersion();
        break;
      }
      case 'agreement.sendOtp': {
        var uotp = Security.requireAuth(token);
        data = AgreementService.sendAgreementOtp(uotp, requestId);
        break;
      }
      case 'agreement.accept': {
        var u1 = Security.requireAuth(token);
        data = AgreementService.acceptMasterAgreement(u1, payload, payload.userAgent, requestId);
        break;
      }
      case 'agreement.getDownload': {
        var uagd = Security.requireAuth(token);
        data = AgreementService.getAgreementDownload(uagd, payload);
        break;
      }
      case 'agreement.publishVersion': {
        var u2 = Security.requireAuth(token, 'settings.manage');
        data = AgreementService.publishVersion(u2, payload, requestId);
        break;
      }
      case 'dashboard.client': {
        var uc = Security.requireAuth(token, 'portal.client');
        data = DashboardService.getClientDashboard(uc);
        break;
      }
      case 'dashboard.admin': {
        var ua = Security.requireAuth(token, 'dashboard.admin');
        data = DashboardService.getAdminDashboard(ua);
        break;
      }
      case 'client.list': {
        var ucl = Security.requireAuth(token, 'clients.read');
        data = ClientService.listClients(ucl, payload);
        break;
      }
      case 'client.detail': {
        var ucd = Security.requireAuth(token);
        var targetId = ucd.role === Config.ROLES.CLIENT ? ucd.clientId : payload.clientId;
        data = ClientService.getClientDetail(ucd, targetId);
        break;
      }
      case 'client.updateProfile': {
        var ucp = Security.requireAuth(token);
        var cid = ucp.role === Config.ROLES.CLIENT ? ucp.clientId : payload.clientId;
        data = ClientService.updateClientProfile(ucp, cid, payload, requestId);
        break;
      }
      case 'client.updateAdmin': {
        var uca = Security.requireAuth(token, 'clients.write');
        data = ClientService.updateClientAdmin(uca, payload.clientId, payload, requestId);
        break;
      }
      case 'client.delete': {
        var ucdel = Security.requireAuth(token, 'clients.write');
        data = ClientService.deleteClient(ucdel, payload.clientId, requestId);
        break;
      }
      case 'service.list': {
        var includeInactive = false;
        if (token) {
          var ctxS = Security.validateSession(token);
          if (ctxS && Security.hasPermission(ctxS.user, 'services.write')) includeInactive = !!payload.includeInactive;
        }
        data = CatalogService.listServices(includeInactive);
        break;
      }
      case 'service.save': {
        var usv = Security.requireAuth(token, 'services.write');
        data = CatalogService.saveService(usv, payload, requestId);
        break;
      }
      case 'service.savePlan': {
        var usp = Security.requireAuth(token, 'services.write');
        data = CatalogService.saveServicePlan(usp, payload, requestId);
        break;
      }
      case 'service.delete': {
        var usd = Security.requireAuth(token, 'services.write');
        data = CatalogService.deleteService(usd, payload.serviceId, requestId);
        break;
      }
      case 'service.deletePlan': {
        var usdp = Security.requireAuth(token, 'services.write');
        data = CatalogService.deletePlan(usdp, payload.planId, requestId);
        break;
      }
      case 'catalog.listBrochures': {
        data = Repo.findAll('Documents', { entityType: 'Catalog', isPrivate: 'false' }, { sortBy: 'createdAt', sortDir: 'desc' });
        break;
      }
      case 'catalog.uploadBrochure': {
        var ucb = Security.requireAuth(token, 'services.write');
        var upRes = DriveService.queueUpload({
          clientId: '',
          entityType: 'Catalog',
          entityId: Utils.cleanString(payload.title || 'Catalog', 80),
          categoryFolder: '02_COMPANY_DOCUMENTS',
          fileName: payload.fileName,
          mimeType: payload.mimeType,
          base64Data: payload.base64Data,
          isPrivate: 'false'
        }, ucb.id);
        data = upRes.document;
        break;
      }
      case 'catalog.deleteBrochure': {
        Security.requireAuth(token, 'services.write');
        var docB = Repo.findById('Documents', payload.documentId);
        if (!docB || docB.entityType !== 'Catalog') throw new Error('NOT_FOUND: Catalog item not found.');
        Repo.remove('Documents', docB.id);
        data = { deleted: true };
        break;
      }
      case 'catalog.downloadBrochure': {
        var docPub = Repo.findById('Documents', payload.documentId);
        if (!docPub || docPub.entityType !== 'Catalog' || docPub.isPrivate !== 'false') {
          throw new Error('FORBIDDEN: Public catalog access only.');
        }
        var bFile = DriveApp.getFileById(docPub.driveFileId);
        var bBlob = bFile.getBlob();
        data = { fileName: docPub.fileName, mimeType: docPub.mimeType, base64Data: Utilities.base64Encode(bBlob.getBytes()) };
        break;
      }
      case 'inquiry.create': {
        var uic = Security.requireAuth(token);
        data = InquiryService.createInquiry(uic, payload, requestId);
        break;
      }
      case 'inquiry.list': {
        var uil = Security.requireAuth(token);
        if (uil.role !== Config.ROLES.CLIENT) Security.requireAuth(token, 'inquiries.read');
        data = InquiryService.listInquiries(uil, payload);
        break;
      }
      case 'inquiry.update': {
        var uiu = Security.requireAuth(token, 'inquiries.write');
        data = InquiryService.updateInquiry(uiu, payload.inquiryId, payload, requestId);
        break;
      }
      case 'inquiry.updateSeoTargets': {
        var uist = Security.requireAuth(token);
        data = InquiryService.updateSeoTargets(uist, payload.inquiryId, payload.targetLocations, requestId);
        break;
      }
      case 'quotation.create': {
        var uqc = Security.requireAuth(token, 'quotations.write');
        data = QuotationService.createQuotation(uqc, payload, requestId);
        break;
      }
      case 'quotation.list': {
        var uql = Security.requireAuth(token);
        if (uql.role !== Config.ROLES.CLIENT) Security.requireAuth(token, 'quotations.read');
        data = QuotationService.listQuotations(uql, payload);
        break;
      }
      case 'quotation.detail': {
        var uqd = Security.requireAuth(token);
        data = QuotationService.getQuotationDetail(uqd, payload.quotationId);
        break;
      }
      case 'quotation.respond': {
        var uqr = Security.requireAuth(token);
        data = QuotationService.respondToQuotation(uqr, payload.quotationId, payload, requestId);
        break;
      }
      case 'project.create': {
        var upc = Security.requireAuth(token, 'projects.write');
        data = ProjectService.createProject(upc, payload, requestId);
        break;
      }
      case 'project.list': {
        var upl = Security.requireAuth(token);
        if (upl.role !== Config.ROLES.CLIENT) Security.requireAuth(token, 'projects.read');
        data = ProjectService.listProjects(upl, payload);
        break;
      }
      case 'project.detail': {
        var upd = Security.requireAuth(token);
        data = ProjectService.getProjectDetail(upd, payload.projectId);
        break;
      }
      case 'project.update': {
        var upu = Security.requireAuth(token, 'projects.write');
        data = ProjectService.updateProject(upu, payload.projectId, payload, requestId);
        break;
      }
      case 'milestone.update': {
        var umu = Security.requireAuth(token, 'projects.write');
        data = ProjectService.updateMilestone(umu, payload.milestoneId, payload, requestId);
        break;
      }
      case 'task.create': {
        var utc = Security.requireAuth(token, 'tasks.write');
        data = TaskService.createTask(utc, payload, requestId);
        break;
      }
      case 'task.list': {
        var utl = Security.requireAuth(token);
        if (utl.role !== Config.ROLES.CLIENT) Security.requireAuth(token, 'tasks.read');
        data = TaskService.listTasks(utl, payload);
        break;
      }
      case 'task.update': {
        var utu = Security.requireAuth(token, 'tasks.write');
        data = TaskService.updateTask(utu, payload.taskId, payload, requestId);
        break;
      }
      case 'task.addComment': {
        var utcm = Security.requireAuth(token);
        data = TaskService.addComment(utcm, payload.taskId, payload.comment, requestId);
        break;
      }
      case 'task.listComments': {
        var utlc = Security.requireAuth(token);
        data = TaskService.listComments(utlc, payload.taskId);
        break;
      }
      case 'chat.createClientConv': {
        var ucc = Security.requireAuth(token);
        data = ChatService.createOrGetClientConversation(ucc, payload, requestId);
        break;
      }
      case 'chat.createInternalConv': {
        var uicv = Security.requireAuth(token, 'chat.internal');
        data = ChatService.createInternalConversation(uicv, payload, requestId);
        break;
      }
      case 'chat.listConversations': {
        var uclc = Security.requireAuth(token);
        data = ChatService.listConversations(uclc, payload);
        break;
      }
      case 'chat.getMessages': {
        var ucgm = Security.requireAuth(token);
        data = ChatService.getMessages(ucgm, payload.conversationId, payload.sinceTimestamp);
        break;
      }
      case 'chat.sendMessage': {
        var ucsm = Security.requireAuth(token);
        data = ChatService.sendMessage(ucsm, payload, requestId);
        break;
      }
      case 'chat.markRead': {
        var ucmr = Security.requireAuth(token);
        data = ChatService.markAsRead(ucmr, payload.conversationId);
        break;
      }
      case 'chat.assignOrUpdate': {
        var ucas = Security.requireAuth(token, 'chat.client');
        data = ChatService.assignOrUpdateConversation(ucas, payload.conversationId, payload, requestId);
        break;
      }
      case 'drive.testConnection': {
        var udt = Security.requireAuth(token, 'drive.manage');
        data = DriveService.testConnection(udt);
        break;
      }
      case 'drive.listJobs': {
        Security.requireAuth(token, 'drive.read');
        data = Repo.findAll('UploadJobs', null, { sortBy: 'createdAt', sortDir: 'desc' }).map(function (j) {
          var copy = Object.assign({}, j);
          delete copy.base64Payload;
          return copy;
        });
        break;
      }
      case 'drive.retryJob': {
        var udr = Security.requireAuth(token, 'drive.manage');
        data = DriveService.retryUploadJob(payload.jobId, udr);
        break;
      }
      case 'drive.processPending': {
        Security.requireAuth(token, 'drive.manage');
        data = DriveService.processPendingUploadJobs();
        break;
      }
      case 'drive.downloadFile': {
        var udf = Security.requireAuth(token);
        data = DriveService.getAuthorizedFileContent(payload.documentId, udf);
        break;
      }
      case 'invoice.create': {
        var uivc = Security.requireAuth(token, 'invoices.write');
        data = InvoiceService.createInvoice(uivc, payload, requestId);
        break;
      }
      case 'invoice.list': {
        var uivl = Security.requireAuth(token);
        if (uivl.role !== Config.ROLES.CLIENT) Security.requireAuth(token, 'invoices.read');
        data = InvoiceService.listInvoices(uivl, payload);
        break;
      }
      case 'invoice.detail': {
        var uivd = Security.requireAuth(token);
        data = InvoiceService.getInvoiceDetail(uivd, payload.invoiceId);
        break;
      }
      case 'invoice.cancel': {
        var uicn = Security.requireAuth(token, 'invoices.write');
        var invCn = Repo.findById('Invoices', payload.invoiceId);
        if (!invCn) throw new Error('NOT_FOUND: Invoice not found.');
        data = Repo.update('Invoices', invCn.id, { status: 'Cancelled', balanceAmount: 0 }, uicn.id);
        Security.audit(uicn, 'INVOICE_CANCELLED', 'Invoice', invCn.id, { invoiceNumber: invCn.invoiceNumber }, 'WARN', requestId);
        break;
      }
      case 'invoice.sendReminder': {
        var uisr = Security.requireAuth(token, 'invoices.write');
        data = InvoiceService.sendPaymentReminder(uisr, payload.invoiceId, requestId, false);
        break;
      }
      case 'invoice.sendAllPendingReminders': {
        var uisra = Security.requireAuth(token, 'invoices.write');
        data = InvoiceService.sendAllPendingReminders(uisra, requestId, false);
        break;
      }
      case 'invoice.submitUpiRef': {
        var uisur = Security.requireAuth(token);
        var invR = Repo.findById('Invoices', payload.invoiceId);
        if (!invR) throw new Error('NOT_FOUND: Invoice not found.');
        Security.assertClientAccess(uisur, invR.clientId);
        var utr = Utils.cleanString(payload.transactionRef, 80);
        if (!utr) throw new Error('VALIDATION_ERROR: UPI UTR / Transaction Reference is required.');
        NotificationService.notifyAdmins(
          'UPI_UTR_SUBMITTED',
          'UPI Reference Submitted: ' + invR.invoiceNumber,
          'Client submitted UPI UTR "' + utr + '" for ' + invR.invoiceNumber + ' (Balance: \u20B9' + invR.balanceAmount + '). Please verify and record payment.',
          'Invoice',
          invR.id
        );
        Security.logActivity(uisur, 'SUBMIT_UPI_UTR', 'Invoice', invR.id, 'UTR: ' + utr, requestId);
        data = { submitted: true, transactionRef: utr };
        break;
      }
      case 'payment.record': {
        var upay = Security.requireAuth(token, 'payments.write');
        data = PaymentService.recordPayment(upay, payload, requestId);
        break;
      }
      case 'payment.list': {
        var upyl = Security.requireAuth(token);
        if (upyl.role !== Config.ROLES.CLIENT) Security.requireAuth(token, 'payments.read');
        data = PaymentService.listPayments(upyl, payload);
        break;
      }
      case 'support.create': {
        var ustc = Security.requireAuth(token);
        data = SupportService.createTicket(ustc, payload, requestId);
        break;
      }
      case 'support.list': {
        var ustl = Security.requireAuth(token);
        if (ustl.role !== Config.ROLES.CLIENT) Security.requireAuth(token, 'support.read');
        data = SupportService.listTickets(ustl, payload);
        break;
      }
      case 'support.detail': {
        var ustd = Security.requireAuth(token);
        data = SupportService.getTicketDetail(ustd, payload.ticketId);
        break;
      }
      case 'support.reply': {
        var ustr = Security.requireAuth(token);
        data = SupportService.replyTicket(ustr, payload.ticketId, payload, requestId);
        break;
      }
      case 'support.updateStatus': {
        var ustu = Security.requireAuth(token);
        data = SupportService.updateTicketStatus(ustu, payload.ticketId, payload, requestId);
        break;
      }
      case 'feedback.submit': {
        var ufbs = Security.requireAuth(token);
        data = FeedbackService.submitFeedback(ufbs, payload, requestId);
        break;
      }
      case 'feedback.list': {
        var ufbl = Security.requireAuth(token);
        if (ufbl.role !== Config.ROLES.CLIENT) Security.requireAuth(token, 'feedback.read');
        data = FeedbackService.listFeedback(ufbl);
        break;
      }
      case 'feedback.respond': {
        var ufbr = Security.requireAuth(token, 'feedback.manage');
        data = FeedbackService.respondFeedback(ufbr, payload.feedbackId, payload);
        break;
      }
      case 'notifications.list': {
        var unl = Security.requireAuth(token);
        data = NotificationService.listMyNotifications(unl);
        break;
      }
      case 'notifications.markRead': {
        var unmr = Security.requireAuth(token);
        data = NotificationService.markRead(unmr, payload.notificationId);
        break;
      }
      case 'notifications.broadcast': {
        var unb = Security.requireAuth(token, 'clients.write');
        data = NotificationService.broadcastFromAdmin(unb, payload, requestId);
        break;
      }
      case 'meeting.schedule': {
        var ums = Security.requireAuth(token);
        data = MeetingService.scheduleMeeting(ums, payload, requestId);
        break;
      }
      case 'meeting.list': {
        var uml = Security.requireAuth(token);
        data = MeetingService.listMeetings(uml);
        break;
      }
      case 'meeting.busySlots': {
        Security.requireAuth(token);
        data = MeetingService.getBusySlots();
        break;
      }
      case 'meeting.cancel': {
        var umc = Security.requireAuth(token);
        data = MeetingService.cancelMeeting(umc, payload.meetingId, requestId);
        break;
      }
      case 'meeting.saveRecording': {
        var umr = Security.requireAuth(token);
        data = MeetingService.saveRecording(umr, payload, requestId);
        break;
      }
      case 'meeting.listRecordings': {
        var umlr = Security.requireAuth(token);
        data = MeetingService.listRecordings(umlr);
        break;
      }
      case 'meeting.deleteRecording': {
        var umdr = Security.requireAuth(token, 'dashboard.admin');
        data = MeetingService.deleteRecording(umdr, payload.documentId, requestId);
        break;
      }
      case 'reports.generate': {
        var urp = Security.requireAuth(token, 'reports.view');
        data = ReportService.generateReport(urp, payload.reportType, payload);
        break;
      }
      case 'settings.get': {
        var usg = Security.requireAuth(token, 'settings.manage');
        data = SettingsService.getAdminSettings(usg);
        break;
      }
      case 'settings.update': {
        var usu = Security.requireAuth(token, 'settings.manage');
        data = SettingsService.updateSettings(usu, payload.updates, requestId);
        break;
      }
      case 'users.listStaff': {
        Security.requireAuth(token, 'users.manage');
        data = SettingsService.listStaffUsers();
        break;
      }
      case 'users.createStaff': {
        var ucs = Security.requireAuth(token, 'users.manage');
        data = SettingsService.createStaffUser(ucs, payload, requestId);
        break;
      }
      case 'users.updateStaff': {
        var uus = Security.requireAuth(token, 'users.manage');
        data = SettingsService.updateStaffUser(uus, payload.userId, payload, requestId);
        break;
      }
      case 'users.deleteStaff': {
        var uds = Security.requireAuth(token, 'users.manage');
        data = SettingsService.deleteStaffUser(uds, payload.userId, requestId);
        break;
      }
      case 'audit.list': {
        Security.requireAuth(token, 'audit.view');
        data = {
          auditLogs: Repo.findAll('AuditLogs', null, { sortBy: 'createdAt', sortDir: 'desc' }).slice(0, 200),
          activityLogs: Repo.findAll('ActivityLogs', null, { sortBy: 'createdAt', sortDir: 'desc' }).slice(0, 200)
        };
        break;
      }
      case 'system.backup': {
        var usb = Security.requireAuth(token, 'settings.manage');
        data = SettingsService.createBackup(usb, requestId);
        break;
      }
      default:
        throw new Error('UNKNOWN_ACTION: ' + action);
    }
    return { ok: true, data: data, requestId: requestId };
  } catch (err) {
    Utils.logError('apiCall:' + action, err, requestId);
    return {
      ok: false,
      error: err && err.message ? err.message : String(err),
      requestId: requestId
    };
  }
}
