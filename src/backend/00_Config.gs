/**
 * 00_Config.gs
 * Central configuration, database schema, RBAC permissions, and constants
 * for Vertex Global Tech Business Management Web Application.
 */

var Config = {
  APP_NAME: 'Vertex Global Tech',
  TAGLINE: 'Global Vision. Vertex Precision.',
  CONTACT_PHONE: '+91 96645 23986',
  CONTACT_EMAIL: 'connectvertexglobal2209@gmail.com',
  WEBSITE_URL: 'https://vertexglobaltech.in/',
  CURRENCY: 'INR',
  CURRENCY_SYMBOL: '\u20B9',
  SESSION_TTL_HOURS: 720,
  PASSWORD_ITERATIONS: 1000,
  LOGIN_MAX_ATTEMPTS: 5,
  LOGIN_LOCKOUT_MINUTES: 15,
  MAX_UPLOAD_BYTES: 10 * 1024 * 1024, // 10 MB per file
  MAX_UPLOAD_RETRIES: 5,
  ALLOWED_MIME_TYPES: [
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain',
    'text/csv',
    'application/json'
  ],

  ROLES: {
    SUPER_ADMIN: 'Super Admin',
    ADMIN: 'Admin',
    SALES_MANAGER: 'Sales Manager',
    PROJECT_MANAGER: 'Project Manager',
    ACCOUNTANT: 'Accountant',
    SUPPORT_STAFF: 'Support Staff',
    GENERAL_STAFF: 'General Staff',
    CLIENT: 'Client'
  },

  STAFF_ROLES: [
    'Super Admin',
    'Admin',
    'Sales Manager',
    'Project Manager',
    'Accountant',
    'Support Staff',
    'General Staff'
  ],

  ALL_PERMISSIONS: [
    'dashboard.admin',
    'clients.read',
    'clients.write',
    'services.read',
    'services.write',
    'inquiries.read',
    'inquiries.write',
    'quotations.read',
    'quotations.write',
    'projects.read',
    'projects.write',
    'tasks.read',
    'tasks.write',
    'chat.client',
    'chat.internal',
    'drive.read',
    'drive.manage',
    'invoices.read',
    'invoices.write',
    'payments.read',
    'payments.write',
    'support.read',
    'support.manage',
    'feedback.read',
    'feedback.manage',
    'reports.view',
    'settings.manage',
    'users.manage',
    'audit.view',
    'portal.client'
  ],

  ROLE_PERMISSIONS: {
    'Super Admin': ['*'],
    'Admin': [
      'dashboard.admin', 'clients.read', 'clients.write', 'services.read', 'services.write',
      'inquiries.read', 'inquiries.write', 'quotations.read', 'quotations.write',
      'projects.read', 'projects.write', 'tasks.read', 'tasks.write',
      'chat.client', 'chat.internal', 'drive.read', 'drive.manage',
      'invoices.read', 'invoices.write', 'payments.read', 'payments.write',
      'support.read', 'support.manage', 'feedback.read', 'feedback.manage',
      'reports.view', 'settings.manage', 'users.manage', 'audit.view'
    ],
    'Sales Manager': [
      'dashboard.admin', 'clients.read', 'clients.write', 'services.read',
      'inquiries.read', 'inquiries.write', 'quotations.read', 'quotations.write',
      'chat.client', 'chat.internal', 'drive.read', 'reports.view'
    ],
    'Project Manager': [
      'dashboard.admin', 'clients.read', 'services.read',
      'projects.read', 'projects.write', 'tasks.read', 'tasks.write',
      'chat.client', 'chat.internal', 'drive.read', 'drive.manage', 'reports.view'
    ],
    'Accountant': [
      'dashboard.admin', 'clients.read', 'quotations.read',
      'invoices.read', 'invoices.write', 'payments.read', 'payments.write',
      'chat.internal', 'drive.read', 'reports.view'
    ],
    'Support Staff': [
      'dashboard.admin', 'clients.read', 'projects.read',
      'support.read', 'support.manage', 'feedback.read', 'feedback.manage',
      'chat.client', 'chat.internal', 'drive.read'
    ],
    'General Staff': [
      'dashboard.admin', 'projects.read', 'tasks.read', 'tasks.write',
      'chat.internal', 'drive.read'
    ],
    'Client': [
      'portal.client', 'services.read'
    ]
  },

  STATUSES: {
    CLIENT: ['Pending Verification', 'Pending Agreement', 'Active', 'Suspended', 'Inactive'],
    INQUIRY: ['New', 'Under Review', 'Contacted', 'Quotation Pending', 'Quotation Sent', 'Approved', 'Rejected', 'Converted', 'Closed'],
    QUOTATION: ['Draft', 'Sent', 'Viewed', 'Changes Requested', 'Accepted', 'Rejected', 'Expired'],
    PROJECT: ['Pending', 'Approved', 'Planning', 'In Progress', 'Client Review', 'Revision', 'Completed', 'On Hold', 'Cancelled'],
    TASK: ['To Do', 'In Progress', 'Under Review', 'Blocked', 'Completed'],
    PAYMENT: ['Pending', 'Partially Paid', 'Paid', 'Overdue', 'Failed', 'Refunded'],
    SUPPORT: ['Open', 'Assigned', 'In Progress', 'Waiting for Client', 'Resolved', 'Closed'],
    UPLOAD_JOB: ['Pending', 'Processing', 'Uploaded', 'Verified', 'Failed', 'Retry Scheduled']
  },

  DRIVE_ROOT_NAME: 'VERTEX_GLOBAL_TECH',
  DRIVE_TOP_FOLDERS: [
    '01_CLIENTS',
    '02_COMPANY_DOCUMENTS',
    '03_AGREEMENT_TEMPLATES',
    '04_QUOTATION_TEMPLATES',
    '05_INVOICE_TEMPLATES',
    '06_REPORTS',
    '07_INTERNAL_DOCUMENTS',
    '08_SYSTEM_EXPORTS'
  ],
  DRIVE_CLIENT_SUBFOLDERS: [
    '01_PROFILE_DOCUMENTS',
    '02_MASTER_AGREEMENT',
    '03_INQUIRIES',
    '04_QUOTATIONS',
    '05_PROJECTS',
    '06_INVOICES',
    '07_PAYMENT_RECEIPTS',
    '08_FEEDBACK',
    '09_SUPPORT_ATTACHMENTS',
    '10_OTHER_DOCUMENTS'
  ],

  CORE_SERVICES: [
    { name: 'Website Development', slug: 'website-development', category: 'Engineering', summary: 'High-converting, responsive corporate websites and web platforms engineered for speed, SEO, and scalability.' },
    { name: 'Application Development', slug: 'application-development', category: 'Engineering', summary: 'Custom web and mobile applications built with modern architectures, secure APIs, and cloud-native reliability.' },
    { name: 'UI/UX Development', slug: 'ui-ux-development', category: 'Design', summary: 'Research-driven interface design, design systems, interactive prototypes, and conversion-focused user experiences.' },
    { name: 'ERP Development', slug: 'erp-development', category: 'Enterprise', summary: 'Tailored Enterprise Resource Planning systems unifying inventory, finance, HR, CRM, and operations.' },
    { name: 'Social Media Management', slug: 'social-media-management', category: 'Growth', summary: 'End-to-end brand storytelling, content calendars, community management, and analytics across social channels.' },
    { name: 'Meta Ads', slug: 'meta-ads', category: 'Performance', summary: 'Full-funnel Facebook and Instagram advertising campaigns with creative testing, pixel tracking, and ROAS optimization.' },
    { name: 'Google Ads', slug: 'google-ads', category: 'Performance', summary: 'High-intent Search, Display, Shopping, and YouTube campaigns engineered for qualified lead generation.' },
    { name: 'Marketplace and Product Listing Management', slug: 'marketplace-listing-management', category: 'Commerce', summary: 'Catalog optimization, A+ content, keyword indexing, and account health management for Amazon, Flipkart, and global marketplaces.' },
    { name: 'VerifyBoost', slug: 'verifyboost', category: 'Trust & Growth', summary: 'Structured brand verification, reputation building, and conversion-trust optimization for digital businesses.' },
    { name: 'WhatsApp API Integration', slug: 'whatsapp-api-integration', category: 'Automation', summary: 'Official WhatsApp Business API onboarding, automated notifications, CRM sync, and conversational workflows.' },
    { name: 'Custom Business Solutions', slug: 'custom-business-solutions', category: 'Consulting', summary: 'Bespoke workflow automation, Google Workspace integrations, API bridges, and digital transformation.' },
    { name: 'SEO, AEO & GEO Services', slug: 'seo-aeo-geo', category: 'Search & AI Growth', summary: 'Annual Search Engine, Answer Engine & Generative Engine Optimization (100% Advance: Domestic \u20B930,000/yr | International \u20B940,000/yr).' },
    { name: 'Graphic Design & Video Editing', slug: 'graphic-video-editing', category: 'Creative', summary: 'Professional social media posts, banners, branding graphics, reels, and high-converting video editing.' },
    { name: 'Lead Data & Telecalling Packs', slug: 'lead-data-packs', category: 'Lead Generation', summary: 'Verified B2B & industry-wise lead data packs (monthly & yearly) for business telecalling, WhatsApp & sales outreach.' },
    { name: 'Hire Dedicated Telecaller (Coming Soon)', slug: 'hire-telecaller', category: 'Lead Generation', summary: 'COMING SOON: Dedicated monthly telecaller packages for sales calls, follow-ups & lead qualification. Email updates when launched!' }
  ],

  SCHEMA: {
    Users: ['id', 'email', 'passwordHash', 'passwordSalt', 'fullName', 'role', 'clientId', 'phone', 'status', 'lastLoginAt', 'resetTokenHash', 'resetTokenExpiry', 'createdAt', 'updatedAt', 'createdBy'],
    Roles: ['id', 'name', 'description', 'isSystem', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    Permissions: ['id', 'roleName', 'permissionKey', 'allowed', 'createdAt', 'updatedAt', 'createdBy'],
    Sessions: ['id', 'userId', 'tokenHash', 'role', 'clientId', 'expiresAt', 'revoked', 'userAgent', 'createdAt', 'updatedAt', 'createdBy'],
    Clients: ['id', 'clientCode', 'userId', 'companyName', 'primaryContactName', 'email', 'mobile', 'whatsapp', 'assignedStaffId', 'agreementId', 'agreementStatus', 'status', 'internalNotes', 'createdAt', 'updatedAt', 'createdBy'],
    ClientProfiles: ['id', 'clientId', 'businessType', 'address', 'city', 'state', 'country', 'gstNumber', 'website', 'businessRequirements', 'logoDataUrl', 'createdAt', 'updatedAt', 'createdBy'],
    Agreements: ['id', 'clientId', 'versionId', 'versionNumber', 'signerName', 'signerEmail', 'acceptedAt', 'documentHash', 'auditEvidenceJson', 'driveFileId', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    AgreementVersions: ['id', 'versionNumber', 'title', 'contentHtml', 'contentHash', 'effectiveDate', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    Services: ['id', 'name', 'slug', 'category', 'summary', 'description', 'featuresJson', 'deliverablesJson', 'addonsJson', 'imageUrl', 'deliveryTimeline', 'duration', 'isFeatured', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    ServicePlans: ['id', 'serviceId', 'planTier', 'planName', 'oneTimePrice', 'monthlyPrice', 'quarterlyPrice', 'yearlyPrice', 'featuresJson', 'deliveryDays', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    Inquiries: ['id', 'inquiryCode', 'clientId', 'serviceId', 'serviceName', 'planId', 'planName', 'billingCycle', 'requirements', 'agreementId', 'assignedStaffId', 'internalNotes', 'rejectionReason', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    InquiryAttachments: ['id', 'inquiryId', 'clientId', 'documentId', 'fileName', 'mimeType', 'fileSize', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    Quotations: ['id', 'quotationCode', 'inquiryId', 'clientId', 'agreementId', 'title', 'subtotal', 'discountAmount', 'taxRate', 'taxAmount', 'totalAmount', 'validUntil', 'paymentTerms', 'milestonesJson', 'deliverablesJson', 'pricingSnapshotJson', 'driveFileId', 'clientFeedback', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    QuotationItems: ['id', 'quotationId', 'serviceId', 'description', 'quantity', 'unitPrice', 'discount', 'lineTotal', 'createdAt', 'updatedAt', 'createdBy'],
    Projects: ['id', 'projectCode', 'clientId', 'quotationId', 'serviceId', 'serviceName', 'projectName', 'assignedManagerId', 'startDate', 'expectedDelivery', 'budget', 'progressPercent', 'deliverablesJson', 'internalNotes', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    ProjectMembers: ['id', 'projectId', 'userId', 'memberRole', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    Milestones: ['id', 'projectId', 'clientId', 'title', 'description', 'dueDate', 'completedAt', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    Tasks: ['id', 'taskCode', 'projectId', 'clientId', 'title', 'description', 'assignedTo', 'priority', 'dueDate', 'completedAt', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    TaskComments: ['id', 'taskId', 'userId', 'authorName', 'comment', 'attachmentDocumentId', 'createdAt', 'updatedAt', 'createdBy'],
    Conversations: ['id', 'type', 'clientId', 'projectId', 'subject', 'assignedStaffId', 'status', 'lastMessageAt', 'lastMessagePreview', 'createdAt', 'updatedAt', 'createdBy'],
    ConversationParticipants: ['id', 'conversationId', 'userId', 'role', 'lastReadAt', 'muted', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    Messages: ['id', 'conversationId', 'senderId', 'senderName', 'senderRole', 'body', 'isInternalNote', 'idempotencyKey', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    MessageAttachments: ['id', 'messageId', 'conversationId', 'documentId', 'fileName', 'mimeType', 'fileSize', 'createdAt', 'updatedAt', 'createdBy'],
    Documents: ['id', 'clientId', 'entityType', 'entityId', 'categoryFolder', 'fileName', 'mimeType', 'fileSize', 'checksumSha256', 'driveFileId', 'driveFolderId', 'versionNumber', 'uploadStatus', 'isPrivate', 'createdAt', 'updatedAt', 'createdBy'],
    Invoices: ['id', 'invoiceNumber', 'clientId', 'projectId', 'quotationId', 'billingName', 'billingAddress', 'gstNumber', 'subtotal', 'discountAmount', 'taxRate', 'taxAmount', 'totalAmount', 'paidAmount', 'balanceAmount', 'dueDate', 'paymentTerms', 'driveFileId', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    InvoiceItems: ['id', 'invoiceId', 'description', 'quantity', 'unitPrice', 'lineTotal', 'createdAt', 'updatedAt', 'createdBy'],
    Payments: ['id', 'receiptNumber', 'invoiceId', 'clientId', 'amount', 'paymentMethod', 'transactionRef', 'paymentDate', 'notes', 'driveFileId', 'verifiedServerSide', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    Feedback: ['id', 'clientId', 'milestoneTrigger', 'entityType', 'entityId', 'overallRating', 'serviceRating', 'communicationRating', 'deliveryRating', 'valueRating', 'comments', 'suggestions', 'attachmentDocumentId', 'testimonialConsent', 'testimonialApproved', 'assignedStaffId', 'adminResponse', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    SupportTickets: ['id', 'ticketCode', 'clientId', 'category', 'priority', 'subject', 'description', 'assignedStaffId', 'status', 'resolvedAt', 'createdAt', 'updatedAt', 'createdBy'],
    SupportMessages: ['id', 'ticketId', 'senderId', 'senderName', 'senderRole', 'body', 'attachmentDocumentId', 'isInternal', 'createdAt', 'updatedAt', 'createdBy'],
    Notifications: ['id', 'userId', 'type', 'title', 'message', 'entityType', 'entityId', 'channel', 'deliveryStatus', 'isRead', 'readAt', 'dedupeKey', 'createdAt', 'updatedAt', 'createdBy'],
    ActivityLogs: ['id', 'userId', 'actorName', 'actorRole', 'action', 'entityType', 'entityId', 'summary', 'requestId', 'createdAt', 'updatedAt', 'createdBy'],
    AuditLogs: ['id', 'userId', 'actorEmail', 'actorRole', 'eventType', 'targetType', 'targetId', 'detailsJson', 'severity', 'requestId', 'createdAt', 'updatedAt', 'createdBy'],
    DriveFolders: ['id', 'folderKey', 'clientId', 'folderName', 'parentFolderId', 'driveFolderId', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    UploadJobs: ['id', 'documentId', 'clientId', 'targetFolderKey', 'fileName', 'mimeType', 'base64Payload', 'checksumSha256', 'retryCount', 'nextRetryAt', 'lastError', 'driveFileId', 'status', 'createdAt', 'updatedAt', 'createdBy'],
    SystemSettings: ['id', 'settingKey', 'settingValue', 'category', 'isSecret', 'description', 'createdAt', 'updatedAt', 'createdBy'],
    IdempotencyKeys: ['id', 'key', 'action', 'responseJson', 'expiresAt', 'createdAt', 'updatedAt', 'createdBy'],
    Meetings: ['id', 'meetingCode', 'clientId', 'clientName', 'companyName', 'clientEmail', 'serviceId', 'serviceName', 'planName', 'agenda', 'startIso', 'endIso', 'durationMinutes', 'meetLink', 'calendarEventId', 'status', 'createdAt', 'updatedAt', 'createdBy']
  }
};
