/**
 * 06_ClientAndAgreementService.gs
 * One-time Client Registration, CRM Profile Management, and Reusable Master Service Agreement (MSA).
 */

var ClientService = {
  registerClient: function (payload, userAgent, requestId) {
    var fullName = Utils.cleanString(payload.fullName, 120);
    var companyName = Utils.cleanString(payload.companyName, 160);
    var businessType = Utils.cleanString(payload.businessType, 80);
    var email = Utils.cleanString(payload.email, 160).toLowerCase();
    var mobile = Utils.normalizePhone(payload.mobile);
    var whatsapp = Utils.normalizePhone(payload.whatsapp || payload.mobile);
    var address = Utils.cleanString(payload.address, 300);
    var city = Utils.cleanString(payload.city, 80);
    var state = Utils.cleanString(payload.state, 80);
    var country = Utils.cleanString(payload.country, 80);
    var gstNumber = Utils.cleanString(payload.gstNumber, 30).toUpperCase();
    if (gstNumber && !Utils.isValidGstin(gstNumber)) {
      throw new Error('VALIDATION_ERROR: Invalid GSTIN format. Expected 15-character GSTIN (e.g. 24AAAAA0000A1Z5) or leave blank.');
    }
    var website = Utils.cleanString(payload.website, 200);
    var businessRequirements = Utils.cleanString(payload.businessRequirements, 2000);
    var password = String(payload.password || '');

    if (!fullName || !companyName || !businessType || !Utils.isValidEmail(email) || !Utils.isValidPhone(mobile)) {
      throw new Error('VALIDATION_ERROR: Full Name, Company Name, Business Type, valid Email, and valid Mobile Number are required.');
    }
    if (!address || !city || !state || !country) {
      throw new Error('VALIDATION_ERROR: Complete address (Address, City, State, Country) is required.');
    }
    if (password.length < 8) {
      throw new Error('VALIDATION_ERROR: Password must be at least 8 characters.');
    }

    // Duplicate email & phone check across Users and Clients
    var dupUser = Repo.findOne('Users', function (u) {
      return String(u.email || '').toLowerCase() === email || Utils.phonesMatch(u.phone, mobile);
    });
    if (dupUser) {
      throw new Error('DUPLICATE_CLIENT: An account with this email or mobile number already exists. Please sign in instead.');
    }
    var dupClient = Repo.findOne('Clients', function (c) {
      return String(c.email || '').toLowerCase() === email || Utils.phonesMatch(c.mobile, mobile);
    });
    if (dupClient) {
      throw new Error('DUPLICATE_CLIENT: A client record with this email or mobile number already exists.');
    }

    return Utils.withLock(function () {
      var seq = Repo.nextSequence('CLIENT');
      var clientCode = Utils.formatSequenceCode('CLIENT', seq, 6);
      var clientId = Utils.generateId('CLI');
      var userId = Utils.generateId('USR');
      var salt = Utils.generateId('SLT');
      var hash = Security.hashPassword(password, salt);

      var user = Repo.insert('Users', {
        id: userId,
        email: email,
        passwordHash: hash,
        passwordSalt: salt,
        fullName: fullName,
        role: Config.ROLES.CLIENT,
        clientId: clientId,
        phone: mobile,
        status: 'Active',
        lastLoginAt: Utils.nowIso()
      }, userId);

      var client = Repo.insert('Clients', {
        id: clientId,
        clientCode: clientCode,
        userId: userId,
        companyName: companyName,
        primaryContactName: fullName,
        email: email,
        mobile: mobile,
        whatsapp: whatsapp,
        assignedStaffId: '',
        agreementId: '',
        agreementStatus: 'Pending',
        status: 'Pending Agreement',
        internalNotes: ''
      }, userId);

      var logoDataUrl = Utils.cleanString(payload.logoDataUrl || '', 45000);
      if (logoDataUrl && logoDataUrl.indexOf('data:image/') !== 0) {
        logoDataUrl = '';
      }

      var profile = Repo.insert('ClientProfiles', {
        clientId: clientId,
        businessType: businessType,
        address: address,
        city: city,
        state: state,
        country: country,
        gstNumber: gstNumber,
        website: website,
        businessRequirements: businessRequirements,
        logoDataUrl: logoDataUrl
      }, userId);

      // Initialize Drive folder tree during registration only if documents are attached;
      // otherwise Drive folders are created lazily on agreement signing / first upload for fast signup.
      if (payload.documents && payload.documents.length) {
        try {
          DriveService.ensureClientFolders(clientCode, clientId, userId);
        } catch (e) {
          Utils.logError('ClientService.registerClient.driveInit', e, requestId);
        }
      }

      // Queue any uploaded onboarding documents
      var uploadedDocs = [];
      if (payload.documents && payload.documents.length) {
        for (var i = 0; i < payload.documents.length; i++) {
          var docItem = payload.documents[i];
          var res = DriveService.queueUpload({
            clientId: clientId,
            entityType: 'ClientProfile',
            entityId: profile.id,
            categoryFolder: '01_PROFILE_DOCUMENTS',
            fileName: docItem.fileName,
            mimeType: docItem.mimeType,
            base64Data: docItem.base64Data
          }, userId);
          uploadedDocs.push(res.document);
        }
      }

      var session = Security.createSession(user, userAgent);
      Security.audit(user, 'CLIENT_REGISTERED', 'Client', clientId, { clientCode: clientCode, companyName: companyName }, 'INFO', requestId);
      Security.logActivity(user, 'REGISTER', 'Client', clientId, companyName + ' registered as ' + clientCode, requestId);

      // Notify Admin
      NotificationService.notifyAdmins(
        'NEW_CLIENT',
        'New Client Registered: ' + companyName,
        fullName + ' (' + clientCode + ') completed registration and is reviewing the Master Service Agreement.',
        'Client',
        clientId
      );

      return {
        token: session.token,
        expiresAt: session.expiresAt,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          clientId: clientId,
          phone: mobile
        },
        permissions: Security.getRolePermissions(user.role),
        client: client,
        clientLogoUrl: logoDataUrl,
        profile: profile,
        documents: uploadedDocs,
        activeAgreement: AgreementService.getActiveVersion()
      };
    });
  },

  listClients: function (user, filters) {
    if (!Security.isStaff(user)) throw new Error('FORBIDDEN: Staff access required.');
    var all = Repo.findAll('Clients', null, { sortBy: 'createdAt', sortDir: 'desc' });
    var profiles = Repo.findAll('ClientProfiles');
    var profileByClient = {};
    for (var i = 0; i < profiles.length; i++) {
      profileByClient[profiles[i].clientId] = profiles[i];
    }

    var search = filters && filters.search ? String(filters.search).toLowerCase() : '';
    var status = filters && filters.status ? filters.status : '';
    var result = [];
    for (var j = 0; j < all.length; j++) {
      var c = all[j];
      if (status && c.status !== status) continue;
      if (search) {
        var hay = [c.clientCode, c.companyName, c.primaryContactName, c.email, c.mobile].join(' ').toLowerCase();
        if (hay.indexOf(search) === -1) continue;
      }
      c.profile = profileByClient[c.id] || {};
      result.push(c);
    }
    return filters && filters.page ? Utils.paginate(result, filters.page, filters.pageSize || 25) : result;
  },

  getClientDetail: function (user, clientId) {
    Security.assertClientAccess(user, clientId);
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');
    var profile = Repo.findOne('ClientProfiles', { clientId: clientId }) || {};
    var agreements = Repo.findAll('Agreements', { clientId: clientId });
    var inquiries = Repo.findAll('Inquiries', { clientId: clientId }, { sortBy: 'createdAt', sortDir: 'desc' });
    var quotations = Repo.findAll('Quotations', { clientId: clientId }, { sortBy: 'createdAt', sortDir: 'desc' });
    var projects = Repo.findAll('Projects', { clientId: clientId }, { sortBy: 'createdAt', sortDir: 'desc' });
    var invoices = Repo.findAll('Invoices', { clientId: clientId }, { sortBy: 'createdAt', sortDir: 'desc' });
    var payments = Repo.findAll('Payments', { clientId: clientId }, { sortBy: 'createdAt', sortDir: 'desc' });
    var tickets = Repo.findAll('SupportTickets', { clientId: clientId }, { sortBy: 'createdAt', sortDir: 'desc' });
    var feedback = Repo.findAll('Feedback', { clientId: clientId }, { sortBy: 'createdAt', sortDir: 'desc' });
    var documents = Repo.findAll('Documents', { clientId: clientId }, { sortBy: 'createdAt', sortDir: 'desc' });

    if (!Security.isStaff(user)) {
      delete client.internalNotes;
      projects.forEach(function (p) { delete p.internalNotes; });
      inquiries.forEach(function (q) { delete q.internalNotes; });
    }

    return {
      client: client,
      profile: profile,
      agreements: agreements,
      inquiries: inquiries,
      quotations: quotations,
      projects: projects,
      invoices: invoices,
      payments: payments,
      tickets: tickets,
      feedback: feedback,
      documents: documents
    };
  },

  updateClientProfile: function (user, clientId, patch, requestId) {
    Security.assertClientAccess(user, clientId);
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');
    var profile = Repo.findOne('ClientProfiles', { clientId: clientId });

    var clientPatch = {};
    if (patch.primaryContactName) clientPatch.primaryContactName = Utils.cleanString(patch.primaryContactName, 120);
    if (patch.companyName) clientPatch.companyName = Utils.cleanString(patch.companyName, 160);
    if (patch.whatsapp) clientPatch.whatsapp = Utils.normalizePhone(patch.whatsapp);
    if (Object.keys(clientPatch).length > 0) {
      Repo.update('Clients', clientId, clientPatch, user.id);
    }

    var profPatch = {};
    var allowedProfileFields = ['businessType', 'address', 'city', 'state', 'country', 'gstNumber', 'website', 'businessRequirements'];
    for (var i = 0; i < allowedProfileFields.length; i++) {
      var f = allowedProfileFields[i];
      if (patch[f] !== undefined) {
        var val = Utils.cleanString(patch[f], f === 'businessRequirements' ? 2000 : 300);
        if (f === 'gstNumber') {
          val = val.toUpperCase();
          if (val && !Utils.isValidGstin(val)) {
            throw new Error('VALIDATION_ERROR: Invalid 15-character GSTIN format.');
          }
        }
        profPatch[f] = val;
      }
    }
    if (patch.logoDataUrl !== undefined) {
      var cleanLogo = Utils.cleanString(patch.logoDataUrl, 45000);
      profPatch.logoDataUrl = (cleanLogo === '' || cleanLogo.indexOf('data:image/') === 0) ? cleanLogo : '';
    }
    if (profile && Object.keys(profPatch).length > 0) {
      Repo.update('ClientProfiles', profile.id, profPatch, user.id);
    }

    Security.logActivity(user, 'UPDATE_PROFILE', 'Client', clientId, 'Updated client profile details', requestId);
    return ClientService.getClientDetail(user, clientId);
  },

  updateClientAdmin: function (user, clientId, patch, requestId) {
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');
    var allowed = {};
    if (patch.status && Config.STATUSES.CLIENT.indexOf(patch.status) !== -1) allowed.status = patch.status;
    if (patch.assignedStaffId !== undefined) allowed.assignedStaffId = Utils.cleanString(patch.assignedStaffId, 40);
    if (patch.internalNotes !== undefined) allowed.internalNotes = Utils.cleanString(patch.internalNotes, 3000);
    var updated = Repo.update('Clients', clientId, allowed, user.id);
    Security.audit(user, 'CLIENT_ADMIN_UPDATED', 'Client', clientId, allowed, 'INFO', requestId);
    return updated;
  },

  deleteClient: function (user, clientId, requestId) {
    if (!Security.isStaff(user)) throw new Error('FORBIDDEN: Staff access required.');
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');

    if (client.userId) {
      Security.revokeAllUserSessions(client.userId, user.id);
      Repo.remove('Users', client.userId);
    }
    var profile = Repo.findOne('ClientProfiles', { clientId: clientId });
    if (profile) Repo.remove('ClientProfiles', profile.id);
    Repo.remove('Clients', clientId);

    Security.audit(user, 'CLIENT_DELETED', 'Client', clientId, {
      clientCode: client.clientCode,
      companyName: client.companyName,
      email: client.email
    }, 'CRITICAL', requestId);
    Security.logActivity(user, 'DELETE_CLIENT', 'Client', clientId, 'Deleted client ' + client.clientCode + ' (' + client.companyName + ')', requestId);
    return { deleted: true, clientId: clientId };
  }
};

var AgreementService = {
  getActiveVersion: function () {
    var active = Repo.findOne('AgreementVersions', { status: 'Active' });
    return active;
  },

  sendAgreementOtp: function (user, requestId) {
    var clientId = user.role === Config.ROLES.CLIENT ? user.clientId : '';
    if (!clientId) throw new Error('FORBIDDEN: Only client accounts can request agreement OTP.');
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');

    var otp = String(Math.floor(100000 + Math.random() * 900000));
    var key = 'VGT_AGREE_OTP_' + clientId;
    var payload = {
      otpHash: Utils.sha256Hex(otp),
      expiresAt: Date.now() + 10 * 60 * 1000
    };
    var otpJson = JSON.stringify(payload);
    CacheService.getScriptCache().put(key, otpJson, 600);
    try { PropertiesService.getScriptProperties().setProperty(key, otpJson); } catch (e) {}

    var emailSent = false;
    try {
      MailApp.sendEmail({
        to: user.email,
        subject: Config.APP_NAME + ' — Service Agreement Verification OTP',
        body: 'Hello ' + user.fullName + ',\n\nYour 6-digit OTP to sign and accept the Vertex Global Tech Service Agreement is: ' + otp + '\nThis OTP is valid for 10 minutes.\n\nRegards,\n' + Config.APP_NAME
      });
      emailSent = true;
    } catch (e) {
      Utils.logError('AgreementService.sendAgreementOtp.mail', e, requestId);
    }

    Security.audit(user, 'MSA_OTP_SENT', 'Client', clientId, { email: user.email }, 'INFO', requestId);
    var res = { sent: emailSent, email: user.email, expiresInMinutes: 10 };
    // In local/Vercel browser simulator only (where MailApp is mocked on window), expose demo OTP for testing
    if (typeof window !== 'undefined' && window.VGT_LOCAL_BRIDGE) {
      res.demoOtp = otp;
    }
    return res;
  },

  acceptMasterAgreement: function (user, payload, userAgent, requestId) {
    var clientId = user.role === Config.ROLES.CLIENT ? user.clientId : payload.clientId;
    Security.assertClientAccess(user, clientId);
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');
    var profile = Repo.findOne('ClientProfiles', { clientId: clientId }) || {};

    var version = AgreementService.getActiveVersion();
    if (!version) throw new Error('NOT_FOUND: No active Master Service Agreement version configured.');

    // Check if already accepted for this version
    var existing = Repo.findOne('Agreements', { clientId: clientId, versionId: version.id, status: 'Accepted' });
    if (existing) {
      return { agreement: existing, alreadyAccepted: true };
    }

    var signerName = Utils.cleanString(payload.signerName || client.primaryContactName, 120);
    var consentChecked = payload.consentAccepted === true || payload.consentAccepted === 'true';
    var signatureDataUrl = Utils.cleanString(payload.signatureDataUrl || '', 60000);
    var otpCode = Utils.cleanString(payload.otpCode || '', 20).replace(/\s+/g, '');

    if (!signerName || !consentChecked) {
      throw new Error('VALIDATION_ERROR: Signer name and explicit electronic acceptance confirmation are required.');
    }
    if (!otpCode) {
      throw new Error('VALIDATION_ERROR: Please enter the 6-digit Email OTP before signing.');
    }
    var otpKey = 'VGT_AGREE_OTP_' + clientId;
    var cachedOtpRaw = CacheService.getScriptCache().get(otpKey);
    if (!cachedOtpRaw) {
      try { cachedOtpRaw = PropertiesService.getScriptProperties().getProperty(otpKey) || ''; } catch (e) {}
    }
    if (!cachedOtpRaw) {
      throw new Error('OTP_EXPIRED: OTP expired or not requested. Please click "Send OTP to Email".');
    }
    var cachedOtp = Utils.parseJsonSafe(cachedOtpRaw, {});
    if (!cachedOtp.otpHash || cachedOtp.expiresAt < Date.now() || !Utils.constantTimeEqual(Utils.sha256Hex(otpCode), cachedOtp.otpHash)) {
      throw new Error('INVALID_OTP: The OTP entered is incorrect.');
    }
    CacheService.getScriptCache().remove(otpKey);
    try { PropertiesService.getScriptProperties().deleteProperty(otpKey); } catch (e) {}

    if (!signatureDataUrl || signatureDataUrl.indexOf('data:image/') !== 0) {
      throw new Error('VALIDATION_ERROR: Please draw your signature on the Signature Pad before submitting.');
    }

    var companySigner = AgreementService._getCompanySigner();
    var acceptedAt = Utils.nowIso();
    var evidence = {
      signerName: signerName,
      signerEmail: user.email,
      userId: user.id,
      clientCode: client.clientCode,
      companyName: client.companyName,
      acceptedAt: acceptedAt,
      otpVerified: true,
      userAgent: Utils.cleanString(userAgent || '', 250),
      consentStatement: 'OTP-verified electronic signature and acceptance of Vertex Global Tech Service Agreement.',
      agreementVersion: version.versionNumber,
      agreementContentHash: version.contentHash,
      signatureDataUrl: signatureDataUrl,
      companySignerName: companySigner.name,
      companySignerDesignation: companySigner.designation,
      companySignerSignature: companySigner.signature
    };
    var documentHash = Utils.sha256Hex(JSON.stringify(evidence) + ':' + version.contentHtml);

    var pdfHtml = AgreementService._buildAgreementPdfHtml(client, profile, version, evidence, documentHash, companySigner);

    var driveFileId = '';
    try {
      var blob = HtmlService.createHtmlOutput(pdfHtml).getAs('application/pdf');
      blob.setName(client.clientCode + '_MSA_v' + version.versionNumber + '.pdf');
      var uploadRes = DriveService.queueUpload({
        clientId: clientId,
        entityType: 'Agreement',
        entityId: version.id,
        categoryFolder: '02_MASTER_AGREEMENT',
        fileName: client.clientCode + '_MSA_v' + version.versionNumber + '.pdf',
        mimeType: 'application/pdf',
        base64Data: Utilities.base64Encode(blob.getBytes())
      }, user.id);
      driveFileId = uploadRes.document ? uploadRes.document.driveFileId : '';
    } catch (e) {
      Utils.logError('AgreementService.acceptMasterAgreement.pdf', e, requestId);
    }

    var agreement = Repo.insert('Agreements', {
      clientId: clientId,
      versionId: version.id,
      versionNumber: version.versionNumber,
      signerName: signerName,
      signerEmail: user.email,
      acceptedAt: acceptedAt,
      documentHash: documentHash,
      auditEvidenceJson: JSON.stringify(evidence),
      driveFileId: driveFileId,
      status: 'Accepted'
    }, user.id);

    Repo.update('Clients', clientId, {
      agreementId: agreement.id,
      agreementStatus: 'Accepted',
      status: 'Active'
    }, user.id);

    Security.audit(user, 'MSA_ACCEPTED', 'Agreement', agreement.id, { version: version.versionNumber, hash: documentHash }, 'INFO', requestId);
    Security.logActivity(user, 'ACCEPT_MSA', 'Agreement', agreement.id, client.companyName + ' accepted MSA v' + version.versionNumber, requestId);

    NotificationService.notifyUser(
      user.id,
      'MSA_ACCEPTED',
      'Master Service Agreement Accepted',
      'Your Master Service Agreement (v' + version.versionNumber + ') is recorded and your account is now Active.',
      'Agreement',
      agreement.id,
      'MSA_' + agreement.id
    );

    return {
      agreement: agreement,
      client: Repo.findById('Clients', clientId),
      alreadyAccepted: false
    };
  },

  _getCompanySigner: function () {
    var rows = Repo.findAll('SystemSettings');
    var map = {};
    for (var i = 0; i < rows.length; i++) {
      map[rows[i].settingKey] = rows[i].settingValue;
    }
    return {
      name: map.company_signer_name || 'Authorized Signatory',
      designation: map.company_signer_designation || 'Vertex Global Tech',
      signature: map.company_signer_signature || '',
      companyName: map.company_name || Config.APP_NAME,
      phone: map.company_phone || Config.CONTACT_PHONE,
      email: map.company_email || Config.CONTACT_EMAIL,
      website: map.company_website || Config.WEBSITE_URL
    };
  },

  _buildAgreementPdfHtml: function (client, profile, version, evidence, documentHash, companySigner) {
    var acceptedAt = (evidence && evidence.acceptedAt) || Utils.nowIso();
    var dateDisplay = String(acceptedAt).substring(0, 10).split('-').reverse().join(' / ');
    var billingAddr = [profile.address, profile.city, profile.state, profile.country].filter(Boolean).join(', ');
    var cSig = (evidence && evidence.signatureDataUrl) ? '<br><img class="sig-img" src="' + evidence.signatureDataUrl + '" alt="Client Signature" />' : '';
    var vSigUrl = (evidence && evidence.companySignerSignature) || (companySigner && companySigner.signature) || '';
    var vSig = vSigUrl
      ? '<br><img class="sig-img" src="' + vSigUrl + '" alt="Vertex Global Tech Signature" />'
      : '<br><em>Electronically Executed</em>';
    var vName = (evidence && evidence.companySignerName) || (companySigner && companySigner.name) || 'Authorized Signatory';
    var vDesig = (evidence && evidence.companySignerDesignation) || (companySigner && companySigner.designation) || 'Vertex Global Tech';

    return '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>' + Utils.escapeHtml(client.clientCode + ' Service Agreement') + '</title>' +
      '<style>body{font-family:Arial,sans-serif;padding:28px;color:#0f172a;line-height:1.45;font-size:12px;}' +
      '.hdr{border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px;}' +
      '.hdr h1{margin:0;font-size:18px;letter-spacing:0.5px;}' +
      '.box{border:1px solid #cbd5e1;background:#f8fafc;padding:12px;border-radius:6px;margin:12px 0;}' +
      '.sig-tbl{width:100%;border-collapse:collapse;margin-top:16px;}' +
      '.sig-tbl td{width:50%;vertical-align:top;border:1px solid #cbd5e1;padding:12px;}' +
      '.sig-img{max-width:220px;max-height:80px;border-bottom:1px solid #64748b;margin:6px 0;background:#fff;}' +
      '.ftr{margin-top:18px;padding-top:8px;border-top:1px solid #cbd5e1;text-align:center;font-size:11px;color:#475569;}' +
      'h2,h4{color:#0f172a;margin:10px 0 4px;}@media print{.no-print{display:none;}}</style></head><body>' +
      '<div class="hdr"><h1>VERTEX GLOBAL TECH &mdash; SERVICE AGREEMENT</h1>' +
      '<div>Date: <strong>' + Utils.escapeHtml(dateDisplay) + '</strong> | Client ID: <strong>' + Utils.escapeHtml(client.clientCode) + '</strong> | Version: <strong>v' + Utils.escapeHtml(version.versionNumber) + '</strong></div></div>' +
      '<div class="box"><strong>CLIENT DETAILS (AUTO-FILLED FROM PROFILE)</strong><br>' +
      '<strong>Client Name:</strong> ' + Utils.escapeHtml(client.primaryContactName) + '<br>' +
      '<strong>Company Name:</strong> ' + Utils.escapeHtml(client.companyName) + (profile.businessType ? ' (' + Utils.escapeHtml(profile.businessType) + ')' : '') + '<br>' +
      '<strong>Billing Address:</strong> ' + Utils.escapeHtml(billingAddr) + '<br>' +
      '<strong>Mobile:</strong> ' + Utils.escapeHtml(client.mobile) + (client.whatsapp ? ' | <strong>WhatsApp:</strong> ' + Utils.escapeHtml(client.whatsapp) : '') + ' | <strong>Email:</strong> ' + Utils.escapeHtml(client.email) + '<br>' +
      (profile.gstNumber ? '<strong>GSTIN:</strong> ' + Utils.escapeHtml(profile.gstNumber) + ' ' : '') +
      (profile.website ? '| <strong>Website:</strong> ' + Utils.escapeHtml(profile.website) : '') +
      '</div>' +
      version.contentHtml +
      '<table class="sig-tbl"><tr>' +
      '<td><strong>CLIENT</strong><br>Name: ' + Utils.escapeHtml((evidence && evidence.signerName) || client.primaryContactName) + '<br>Company: ' + Utils.escapeHtml(client.companyName) +
      '<br>Signature:' + cSig +
      '<br>Date: ' + Utils.escapeHtml(dateDisplay) + '<br>Verification: Email OTP Verified</td>' +
      '<td><strong>VERTEX GLOBAL TECH</strong><br>Authorized Person: ' + Utils.escapeHtml(vName) +
      (vDesig ? '<br>Designation: ' + Utils.escapeHtml(vDesig) : '') +
      '<br>Signature:' + vSig +
      '<br>Date: ' + Utils.escapeHtml(dateDisplay) +
      '<br>SHA-256: ' + Utils.escapeHtml(String(documentHash || '').substring(0, 24)) + '...</td>' +
      '</tr></table>' +
      '<div class="ftr">' + Utils.escapeHtml((companySigner && companySigner.companyName) || 'VERTEX GLOBAL TECH') + ' | ' + Utils.escapeHtml((companySigner && companySigner.phone) || '+91 9664523986') + ' | ' + Utils.escapeHtml((companySigner && companySigner.email) || 'connectvertexglobal2209@gmail.com') + ' | ' + Utils.escapeHtml((companySigner && companySigner.website) || 'vertexglobaltech.in') + ' | Ahmedabad, Gujarat, India</div>' +
      '</body></html>';
  },

  getAgreementDownload: function (user, payload) {
    var clientId = user.role === Config.ROLES.CLIENT ? user.clientId : payload.clientId;
    Security.assertClientAccess(user, clientId);
    var client = Repo.findById('Clients', clientId);
    if (!client) throw new Error('NOT_FOUND: Client not found.');
    var profile = Repo.findOne('ClientProfiles', { clientId: clientId }) || {};
    var agreements = Repo.findAll('Agreements', { clientId: clientId, status: 'Accepted' }, { sortBy: 'createdAt', sortDir: 'desc' });
    if (!agreements.length) throw new Error('NOT_FOUND: No signed agreement found for this client.');
    var ag = agreements[0];
    var version = Repo.findById('AgreementVersions', ag.versionId) || AgreementService.getActiveVersion();
    var ev = Utils.parseJsonSafe(ag.auditEvidenceJson, {});
    var companySigner = AgreementService._getCompanySigner();
    var doc = Repo.findOne('Documents', { clientId: clientId, entityType: 'Agreement' });
    return {
      fileName: client.clientCode + '_MSA_v' + ag.versionNumber + '.pdf',
      documentId: doc ? doc.id : '',
      driveFileId: ag.driveFileId || '',
      pdfHtml: AgreementService._buildAgreementPdfHtml(client, profile, version, ev, ag.documentHash, companySigner)
    };
  },

  publishVersion: function (user, payload, requestId) {
    var versionNumber = Utils.cleanString(payload.versionNumber, 20);
    var title = Utils.cleanString(payload.title, 180);
    var contentHtml = String(payload.contentHtml || '').trim();
    if (!versionNumber || !title || !contentHtml) {
      throw new Error('VALIDATION_ERROR: Version number, title, and HTML content are required.');
    }
    var existing = Repo.findAll('AgreementVersions', { status: 'Active' });
    for (var i = 0; i < existing.length; i++) {
      Repo.update('AgreementVersions', existing[i].id, { status: 'Archived' }, user.id);
    }
    var created = Repo.insert('AgreementVersions', {
      versionNumber: versionNumber,
      title: title,
      contentHtml: contentHtml,
      contentHash: Utils.sha256Hex(contentHtml),
      effectiveDate: Utils.nowIso(),
      status: 'Active'
    }, user.id);
    Security.audit(user, 'MSA_VERSION_PUBLISHED', 'AgreementVersion', created.id, { versionNumber: versionNumber }, 'INFO', requestId);
    return created;
  }
};
