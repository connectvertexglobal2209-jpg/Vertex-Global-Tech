/**
 * 03_Security.gs
 * Server-side authentication, password hashing, session management,
 * RBAC permission enforcement, client isolation, rate limiting, and audit logging.
 */

var Security = {
  _getPepper: function () {
    var props = PropertiesService.getScriptProperties();
    var pepper = props.getProperty('VGT_AUTH_PEPPER');
    if (!pepper) {
      pepper = Utils.generateId('PPR') + Utils.generateId('KEY');
      props.setProperty('VGT_AUTH_PEPPER', pepper);
    }
    return pepper;
  },

  hashPassword: function (password, salt) {
    var pepper = Security._getPepper();
    var current = String(salt) + ':' + String(password) + ':' + pepper;
    for (var i = 0; i < Config.PASSWORD_ITERATIONS; i++) {
      current = Utils.sha256Hex(current);
    }
    return current;
  },

  verifyPassword: function (password, salt, expectedHash) {
    if (!password || !salt || !expectedHash) return false;
    var computed = Security.hashPassword(password, salt);
    return Utils.constantTimeEqual(computed, expectedHash);
  },

  createSession: function (user, userAgent) {
    var rawToken = Utils.generateId('SES') + '_' + Utils.generateId('TKN') + '_' + Utils.sha256Hex(Math.random() + ':' + Date.now()).substring(0, 16);
    var tokenHash = Utils.sha256Hex(rawToken);
    var expiresAt = Utils.addHoursIso(Config.SESSION_TTL_HOURS);
    Repo.insert('Sessions', {
      userId: user.id,
      tokenHash: tokenHash,
      role: user.role,
      clientId: user.clientId || '',
      expiresAt: expiresAt,
      revoked: 'false',
      userAgent: Utils.cleanString(userAgent || '', 200)
    }, user.id);
    return {
      token: rawToken,
      expiresAt: expiresAt
    };
  },

  validateSession: function (rawToken) {
    if (!rawToken) return null;
    var tokenHash = Utils.sha256Hex(rawToken);
    var session = Repo.findOne('Sessions', { tokenHash: tokenHash, revoked: 'false' });
    if (!session) return null;
    if (session.expiresAt && session.expiresAt < Utils.nowIso()) {
      Repo.update('Sessions', session.id, { revoked: 'true' }, 'SYSTEM');
      return null;
    }
    var user = Repo.findById('Users', session.userId);
    if (!user || user.status !== 'Active') {
      return null;
    }
    // Slide 30-day inactivity expiration forward when active (at most once per 12h)
    try {
      var updMs = Date.parse(session.updatedAt || session.createdAt || '');
      if (isNaN(updMs) || (Date.now() - updMs) > 12 * 3600 * 1000) {
        Repo.update('Sessions', session.id, { expiresAt: Utils.addHoursIso(Config.SESSION_TTL_HOURS) }, 'SYSTEM');
      }
    } catch (e) {}
    return {
      session: session,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        clientId: user.clientId || '',
        phone: user.phone || '',
        status: user.status
      }
    };
  },

  revokeSession: function (rawToken) {
    if (!rawToken) return false;
    var tokenHash = Utils.sha256Hex(rawToken);
    var session = Repo.findOne('Sessions', { tokenHash: tokenHash });
    if (!session) return false;
    Repo.update('Sessions', session.id, { revoked: 'true' }, session.userId);
    return true;
  },

  revokeAllUserSessions: function (userId, actorId) {
    var sessions = Repo.findAll('Sessions', { userId: userId, revoked: 'false' });
    for (var i = 0; i < sessions.length; i++) {
      Repo.update('Sessions', sessions[i].id, { revoked: 'true' }, actorId || userId);
    }
  },

  getRolePermissions: function (roleName) {
    if (roleName === Config.ROLES.SUPER_ADMIN) return ['*'];
    var rows = Repo.findAll('Permissions', { roleName: roleName, allowed: 'true' });
    if (rows.length > 0) {
      return rows.map(function (r) { return r.permissionKey; });
    }
    return Config.ROLE_PERMISSIONS[roleName] || [];
  },

  hasPermission: function (user, permissionKey) {
    if (!user) return false;
    if (user.role === Config.ROLES.SUPER_ADMIN) return true;
    if (!permissionKey) return true;
    var perms = Security.getRolePermissions(user.role);
    return perms.indexOf('*') !== -1 || perms.indexOf(permissionKey) !== -1;
  },

  requireAuth: function (rawToken, permissionKey) {
    var ctx = Security.validateSession(rawToken);
    if (!ctx) {
      throw new Error('UNAUTHORIZED: Session expired or invalid. Please sign in.');
    }
    if (permissionKey && !Security.hasPermission(ctx.user, permissionKey)) {
      Security.audit(ctx.user, 'PERMISSION_DENIED', 'Permission', permissionKey, { role: ctx.user.role }, 'WARN');
      throw new Error('FORBIDDEN: You do not have permission (' + permissionKey + ').');
    }
    return ctx.user;
  },

  assertClientAccess: function (user, targetClientId) {
    if (!user) throw new Error('UNAUTHORIZED: Authentication required.');
    if (user.role === Config.ROLES.CLIENT) {
      if (!user.clientId || user.clientId !== targetClientId) {
        Security.audit(user, 'CROSS_CLIENT_ACCESS_BLOCKED', 'Client', targetClientId, { userClientId: user.clientId }, 'CRITICAL');
        throw new Error('FORBIDDEN: Access to another client record is strictly prohibited.');
      }
      return true;
    }
    if (Config.STAFF_ROLES.indexOf(user.role) !== -1) {
      return true;
    }
    throw new Error('FORBIDDEN: Invalid role.');
  },

  isStaff: function (user) {
    return user && Config.STAFF_ROLES.indexOf(user.role) !== -1;
  },

  checkLoginRateLimit: function (email) {
    var key = 'VGT_LOGIN_FAIL_' + Utils.sha256Hex(String(email || '').toLowerCase());
    try {
      var raw = CacheService.getScriptCache().get(key);
      if (raw) {
        var data = JSON.parse(raw);
        if (data.count >= Config.LOGIN_MAX_ATTEMPTS && data.lockedUntil > Date.now()) {
          var minsLeft = Math.ceil((data.lockedUntil - Date.now()) / 60000);
          throw new Error('RATE_LIMITED: Too many failed login attempts. Try again in ' + minsLeft + ' minute(s).');
        }
      }
    } catch (e) {
      if (e.message && e.message.indexOf('RATE_LIMITED') === 0) throw e;
    }
  },

  recordFailedLogin: function (email) {
    var key = 'VGT_LOGIN_FAIL_' + Utils.sha256Hex(String(email || '').toLowerCase());
    var count = 1;
    try {
      var raw = CacheService.getScriptCache().get(key);
      if (raw) {
        var prev = JSON.parse(raw);
        count = (prev.count || 0) + 1;
      }
      var lockedUntil = count >= Config.LOGIN_MAX_ATTEMPTS
        ? Date.now() + Config.LOGIN_LOCKOUT_MINUTES * 60 * 1000
        : 0;
      CacheService.getScriptCache().put(key, JSON.stringify({ count: count, lockedUntil: lockedUntil }), Config.LOGIN_LOCKOUT_MINUTES * 60);
    } catch (e) {}
  },

  clearLoginAttempts: function (email) {
    var key = 'VGT_LOGIN_FAIL_' + Utils.sha256Hex(String(email || '').toLowerCase());
    try {
      CacheService.getScriptCache().remove(key);
    } catch (e) {}
  },

  audit: function (user, eventType, targetType, targetId, detailsObj, severity, requestId) {
    try {
      Repo.insert('AuditLogs', {
        userId: user ? user.id : 'ANONYMOUS',
        actorEmail: user ? user.email : '',
        actorRole: user ? user.role : '',
        eventType: eventType,
        targetType: targetType || '',
        targetId: targetId || '',
        detailsJson: JSON.stringify(detailsObj || {}),
        severity: severity || 'INFO',
        requestId: requestId || ''
      }, user ? user.id : 'SYSTEM');
    } catch (e) {
      Utils.logError('Security.audit', e, requestId);
    }
  },

  logActivity: function (user, action, entityType, entityId, summary, requestId) {
    try {
      Repo.insert('ActivityLogs', {
        userId: user ? user.id : 'SYSTEM',
        actorName: user ? user.fullName : 'System',
        actorRole: user ? user.role : 'SYSTEM',
        action: action,
        entityType: entityType || '',
        entityId: entityId || '',
        summary: summary || '',
        requestId: requestId || ''
      }, user ? user.id : 'SYSTEM');
    } catch (e) {
      Utils.logError('Security.logActivity', e, requestId);
    }
  }
};
