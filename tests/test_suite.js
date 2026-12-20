// tests/test_suite.js
// Comprehensive End-to-End Test Suite for Vertex Global Tech (GAS Backend)

function runAllTests() {
  var results = [];
  function assert(cond, msg) {
    if (!cond) throw new Error('ASSERTION_FAILED: ' + msg);
  }
  function test(name, fn) {
    try {
      fn();
      results.push({ name: name, ok: true });
    } catch (e) {
      results.push({ name: name, ok: false, error: e && e.message ? e.message : String(e) });
    }
  }

  // Set deterministic bootstrap admin password for test
  PropertiesService.getScriptProperties().setProperty('VGT_BOOTSTRAP_ADMIN_PASS', 'AdminPass#2026');

  test('1. Schema & Initial Data Seeding (12 Services, Roles, MSA, Admin)', function () {
    var cfgRes = apiCall('public.getConfig', {}, '');
    assert(cfgRes.ok, 'public.getConfig should succeed');
    assert(cfgRes.data.services.length === 12, 'Expected 12 core services, got ' + cfgRes.data.services.length);
    assert(cfgRes.data.company.name === 'Vertex Global Tech', 'Company name mismatch');
  });

  var adminToken = '';
  var client1Token = '';
  var client1Id = '';
  var client2Token = '';
  var client2Id = '';

  test('2. Admin Login & Dashboard KPIs', function () {
    var login = apiCall('auth.login', { email: 'connectvertexglobal2209@gmail.com', password: 'AdminPass#2026' }, '');
    assert(login.ok, 'Admin login failed: ' + login.error);
    adminToken = login.data.token;
    var dash = apiCall('dashboard.admin', {}, adminToken);
    assert(dash.ok, 'Admin dashboard failed');
    assert(dash.data.kpis.totalClients === 0, 'Expected 0 clients initially');
    var cl = apiCall('client.list', {}, adminToken);
    assert(cl.ok, 'client.list failed: ' + cl.error);
  });

  test('3. Client Registration & Duplicate Prevention', function () {
    var reg1 = apiCall('client.register', {
      fullName: 'Aarav Patel',
      companyName: 'Aarav Retail Pvt Ltd',
      businessType: 'Private Limited',
      email: 'aarav@aaravretail.com',
      mobile: '+91 9876543210',
      address: '101 SG Highway',
      city: 'Ahmedabad',
      state: 'Gujarat',
      country: 'India',
      gstNumber: '24AAAAA0000A1Z5',
      password: 'ClientPass#123'
    }, '');
    assert(reg1.ok, 'Client 1 registration failed: ' + reg1.error);
    assert(reg1.data.client.clientCode === 'CLIENT_000001', 'Expected CLIENT_000001, got ' + reg1.data.client.clientCode);
    client1Token = reg1.data.token;
    client1Id = reg1.data.client.id;

    // Duplicate email must fail
    var dupEmail = apiCall('client.register', {
      fullName: 'Other', companyName: 'Other Co', businessType: 'LLP',
      email: 'aarav@aaravretail.com', mobile: '+91 9999988888',
      address: '1 Road', city: 'Surat', state: 'Gujarat', country: 'India', password: 'Password#123'
    }, '');
    assert(!dupEmail.ok && dupEmail.error.indexOf('DUPLICATE_CLIENT') === 0, 'Duplicate email should be rejected');

    // Duplicate phone must fail
    var dupPhone = apiCall('client.register', {
      fullName: 'Other', companyName: 'Other Co', businessType: 'LLP',
      email: 'other@co.com', mobile: '9876543210',
      address: '1 Road', city: 'Surat', state: 'Gujarat', country: 'India', password: 'Password#123'
    }, '');
    assert(!dupPhone.ok && dupPhone.error.indexOf('DUPLICATE_CLIENT') === 0, 'Duplicate phone should be rejected');

    // Register Client 2 for isolation tests
    var reg2 = apiCall('client.register', {
      fullName: 'Neha Shah', companyName: 'Shah Logistics', businessType: 'LLP',
      email: 'neha@shahlogistics.com', mobile: '+91 9123456789',
      address: '22 Ring Road', city: 'Vadodara', state: 'Gujarat', country: 'India', password: 'Client2Pass#123'
    }, '');
    assert(reg2.ok, 'Client 2 registration failed');
    client2Token = reg2.data.token;
    client2Id = reg2.data.client.id;
  });

  test('4. Master Service Agreement OTP Verification, Signature & PDF Vaulting', function () {
    var sigSample = 'data:image/png;base64,iVBORw0KGgo=';
    var otpRes = apiCall('agreement.sendOtp', {}, client1Token);
    assert(otpRes.ok && otpRes.data.sent, 'Send OTP failed');
    // Extract OTP from MailApp mock
    var lastMail = window.__SENT_EMAILS[window.__SENT_EMAILS.length - 1];
    var m = lastMail.body.match(/(\d{6})/);
    assert(m, '6-digit OTP should be in email body');
    var otp = m[1];

    var badOtp = apiCall('agreement.accept', { signerName: 'Aarav Patel', consentAccepted: true, signatureDataUrl: sigSample, otpCode: '000000' }, client1Token);
    assert(!badOtp.ok && badOtp.error.indexOf('INVALID_OTP') === 0, 'Wrong OTP must be rejected');

    var msa = apiCall('agreement.accept', { signerName: 'Aarav Patel', consentAccepted: true, signatureDataUrl: sigSample, otpCode: otp }, client1Token);
    assert(msa.ok, 'MSA acceptance failed: ' + msa.error);
    assert(msa.data.agreement.status === 'Accepted', 'Agreement status should be Accepted');
    assert(msa.data.client.status === 'Active', 'Client should be Active after MSA');
    assert(msa.data.agreement.driveFileId, 'MSA PDF should have a Drive File ID');

    // Re-accepting returns existing without duplicating
    var msa2 = apiCall('agreement.accept', { signerName: 'Aarav Patel', consentAccepted: true, signatureDataUrl: sigSample, otpCode: otp }, client1Token);
    assert(msa2.ok && msa2.data.alreadyAccepted === true, 'Re-acceptance should be idempotent');
  });

  test('5. Cross-Client Isolation & RBAC Enforcement', function () {
    // Client 2 tries to access Client 1's detail
    var cross = apiCall('client.detail', { clientId: client1Id }, client2Token);
    // Note: router forces ucd.clientId for Client role, so let's also test direct assertClientAccess & quotation isolation
    var svcs = apiCall('service.list', {}, client1Token).data;
    var inq = apiCall('inquiry.create', {
      serviceId: svcs[0].id,
      planId: svcs[0].plans[0].id,
      requirements: 'Need corporate website'
    }, client1Token);
    assert(inq.ok, 'Inquiry creation failed');

    var qt = apiCall('quotation.create', {
      clientId: client1Id,
      inquiryId: inq.data.id,
      title: 'Website Quote',
      items: [{ serviceId: svcs[0].id, description: 'Website Dev', quantity: 1, unitPrice: 20000 }],
      milestones: [{ title: 'Design' }, { title: 'Launch' }]
    }, adminToken);
    assert(qt.ok, 'Quotation creation failed: ' + qt.error);

    // Client 2 tries to view Client 1's quotation
    var stealQuote = apiCall('quotation.detail', { quotationId: qt.data.id }, client2Token);
    assert(!stealQuote.ok && stealQuote.error.indexOf('FORBIDDEN') === 0, 'Client 2 must NOT access Client 1 quotation');

    // Client 1 tries to access Admin Dashboard
    var adminAttempt = apiCall('dashboard.admin', {}, client1Token);
    assert(!adminAttempt.ok && adminAttempt.error.indexOf('FORBIDDEN') === 0, 'Client must NOT access admin dashboard');
  });

  var projectId = '';
  test('6. Quotation Acceptance -> Auto Project & Task Workflow', function () {
    var quotes = apiCall('quotation.list', {}, client1Token).data;
    assert(quotes.length === 1, 'Client 1 should see 1 quotation');
    var acc = apiCall('quotation.respond', { quotationId: quotes[0].id, decision: 'Accept' }, client1Token);
    assert(acc.ok, 'Quotation accept failed: ' + acc.error);
    assert(acc.data.project && acc.data.project.projectCode === 'PRJ_000001', 'Project should be created automatically');
    projectId = acc.data.project.id;

    var tsk = apiCall('task.create', { projectId: projectId, title: 'Setup Staging', priority: 'High' }, adminToken);
    assert(tsk.ok, 'Task creation failed');
    var upd = apiCall('task.update', { taskId: tsk.data.id, status: 'Completed' }, adminToken);
    assert(upd.ok && upd.data.status === 'Completed' && upd.data.completedAt, 'Task completion failed');
  });

  test('7. Client-Admin Chat, Internal Notes Isolation & Idempotency', function () {
    var conv = apiCall('chat.createClientConv', {}, client1Token);
    assert(conv.ok, 'Create client conv failed');
    var convId = conv.data.id;

    // Client sends message with idempotency key
    var m1 = apiCall('chat.sendMessage', { conversationId: convId, body: 'Hello Vertex team!', idempotencyKey: 'IDEMP_1' }, client1Token);
    var m1dup = apiCall('chat.sendMessage', { conversationId: convId, body: 'Hello Vertex team!', idempotencyKey: 'IDEMP_1' }, client1Token);
    assert(m1.ok && !m1.data.deduplicated, 'First message should send');
    assert(m1dup.ok && m1dup.data.deduplicated, 'Duplicate idempotencyKey should deduplicate');

    // Admin sends internal note
    var note = apiCall('chat.sendMessage', { conversationId: convId, body: 'Internal pricing note', isInternalNote: true }, adminToken);
    assert(note.ok, 'Admin internal note failed');

    // Client fetches messages -> must NOT see internal note
    var clientMsgs = apiCall('chat.getMessages', { conversationId: convId }, client1Token).data;
    assert(clientMsgs.length === 1, 'Client should only see 1 public message, saw ' + clientMsgs.length);

    // Client 2 cannot read Client 1 chat
    var spy = apiCall('chat.getMessages', { conversationId: convId }, client2Token);
    assert(!spy.ok && spy.error.indexOf('FORBIDDEN') === 0, 'Client 2 must NOT read Client 1 chat');

    // Internal staff chat
    var iconv = apiCall('chat.createInternalConv', { subject: 'Ops Sync' }, adminToken);
    assert(iconv.ok, 'Internal staff conv failed');
    var clientAccessInternal = apiCall('chat.getMessages', { conversationId: iconv.data.id }, client1Token);
    assert(!clientAccessInternal.ok, 'Client must NOT access internal staff chat');
  });

  test('8. Google Drive Outbox Failure & Retry Recovery', function () {
    window.__MOCK_DRIVE_FAIL = true;
    var b64 = Utilities.base64Encode(Utilities.newBlob('hello-pdf-content', 'application/pdf', 'test.pdf').getBytes());
    var up = DriveService.queueUpload({
      clientId: client1Id,
      entityType: 'Project',
      entityId: projectId,
      categoryFolder: '05_PROJECTS',
      fileName: 'spec.pdf',
      mimeType: 'application/pdf',
      base64Data: b64
    }, 'SYSTEM');
    assert(up.document.uploadStatus === 'Retry Scheduled', 'Expected Retry Scheduled on Drive outage, got ' + up.document.uploadStatus);

    // Recover Drive and manually retry
    window.__MOCK_DRIVE_FAIL = false;
    var retried = apiCall('drive.retryJob', { jobId: up.job.id }, adminToken);
    assert(retried.ok && retried.data.status === 'Verified', 'Retry should succeed and verify');
  });

  test('9. Invoicing, Partial/Full Payments & Overpayment Guard', function () {
    var inv = apiCall('invoice.create', {
      clientId: client1Id,
      projectId: projectId,
      taxRate: 18,
      items: [{ description: 'Website Milestone 1', quantity: 1, unitPrice: 10000 }]
    }, adminToken);
    assert(inv.ok && inv.data.totalAmount === 11800, 'Invoice total should be 11800, got ' + inv.data.totalAmount);

    var p1 = apiCall('payment.record', { invoiceId: inv.data.id, amount: 5000, paymentMethod: 'UPI', transactionRef: 'UPI123' }, adminToken);
    assert(p1.ok && p1.data.invoice.status === 'Partially Paid' && p1.data.invoice.balanceAmount === 6800, 'Partial payment failed');

    var over = apiCall('payment.record', { invoiceId: inv.data.id, amount: 9000, paymentMethod: 'UPI', transactionRef: 'UPI999' }, adminToken);
    assert(!over.ok, 'Overpayment must be rejected');

    var p2 = apiCall('payment.record', { invoiceId: inv.data.id, amount: 6800, paymentMethod: 'Bank Transfer', transactionRef: 'NEFT456' }, adminToken);
    assert(p2.ok && p2.data.invoice.status === 'Paid' && p2.data.invoice.balanceAmount === 0, 'Full payment settlement failed');
  });

  test('10. Support Tickets, Feedback, Reports & Backup', function () {
    var tk = apiCall('support.create', { subject: 'DNS Setup Help', category: 'Technical', priority: 'High', description: 'Need A record' }, client1Token);
    assert(tk.ok, 'Ticket creation failed');
    var rep = apiCall('support.reply', { ticketId: tk.data.id, body: 'Point A record to 1.2.3.4' }, adminToken);
    assert(rep.ok, 'Ticket reply failed');

    var fb = apiCall('feedback.submit', { overallRating: 5, comments: 'Great work!', testimonialConsent: true }, client1Token);
    assert(fb.ok, 'Feedback submit failed');

    var rpt = apiCall('reports.generate', { reportType: 'payments' }, adminToken);
    assert(rpt.ok && rpt.data.count === 2, 'Payments report should have 2 records');

    var bkp = apiCall('system.backup', {}, adminToken);
    assert(bkp.ok && bkp.data.uploadStatus === 'Verified', 'System backup to Drive failed');

    // Meeting scheduler + slot clash prevention
    var futureIso = new Date(Date.now() + 86400000).toISOString();
    var mtg = apiCall('meeting.schedule', { startIso: futureIso, durationMinutes: 30, agenda: 'Website kickoff', planName: 'Standard Plan' }, client1Token);
    assert(mtg.ok && mtg.data.meetLink, 'Meeting schedule failed: ' + mtg.error);
    var clash = apiCall('meeting.schedule', { startIso: futureIso, durationMinutes: 30, agenda: 'Overlap test' }, client2Token);
    assert(!clash.ok && clash.error.indexOf('SLOT_UNAVAILABLE') === 0, 'Overlapping meeting slot must be rejected');
  });

  test('11. Session Logout, Revocation & Secure Admin Account Delete', function () {
    var lo = apiCall('auth.logout', {}, client1Token);
    assert(lo.ok, 'Logout failed');
    var after = apiCall('client.detail', {}, client1Token);
    assert(!after.ok && after.error.indexOf('UNAUTHORIZED') === 0, 'Revoked session must fail');

    // Admin deletes Client 2 account -> Client 2 session immediately fails
    var del = apiCall('client.delete', { clientId: client2Id }, adminToken);
    assert(del.ok && del.data.deleted === true, 'Admin client delete failed: ' + del.error);
    var c2After = apiCall('client.detail', {}, client2Token);
    assert(!c2After.ok && c2After.error.indexOf('UNAUTHORIZED') === 0, 'Deleted client session must be revoked');
  });

  return results;
}
