$ErrorActionPreference = 'Stop'
$root = 'C:\Users\Dhaval\.gemini\antigravity\scratch\vertex-global-tech-gas'
$backendFiles = Get-ChildItem -Path (Join-Path $root 'src\backend') -Filter '*.gs' | Sort-Object Name

$gasMock = @'
window.__MOCK_DRIVE_FAIL = false;
var Logger = { log: function (m) { console.log(m); } };
var Session = { getEffectiveUser: function () { return { getEmail: function () { return 'connectvertexglobal2209@gmail.com'; } }; } };
var MailApp = { sendEmail: function (opts) { window.__SENT_EMAILS = window.__SENT_EMAILS || []; window.__SENT_EMAILS.push(opts); } };
var PropertiesService = (function () {
  var store = {};
  return {
    getScriptProperties: function () {
      return {
        getProperty: function (k) { return store.hasOwnProperty(k) ? store[k] : null; },
        setProperty: function (k, v) { store[k] = String(v); }
      };
    }
  };
})();
var CacheService = (function () {
  var cache = {};
  return {
    getScriptCache: function () {
      return {
        get: function (k) { return cache.hasOwnProperty(k) ? cache[k] : null; },
        put: function (k, v) { cache[k] = String(v); },
        remove: function (k) { delete cache[k]; }
      };
    }
  };
})();
var LockService = {
  getScriptLock: function () {
    return { tryLock: function () { return true; }, releaseLock: function () {} };
  }
};
var Utilities = {
  DigestAlgorithm: { SHA_256: 'SHA_256' },
  Charset: { UTF_8: 'UTF_8' },
  getUuid: function () {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  },
  computeDigest: function (alg, input) {
    // Pure JS synchronous SHA-256 for test runtime
    var bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
    var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var l = bytes.length * 8;
    var padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
    padded.set(bytes); padded[bytes.length] = 0x80;
    var dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 4, l >>> 0, false);
    var w = new Int32Array(64);
    for (var i = 0; i < padded.length; i += 64) {
      for (var t = 0; t < 16; t++) w[t] = dv.getInt32(i + t * 4, false);
      for (var t = 16; t < 64; t++) {
        var s0 = ((w[t-15]>>>7)|(w[t-15]<<25))^((w[t-15]>>>18)|(w[t-15]<<14))^(w[t-15]>>>3);
        var s1 = ((w[t-2]>>>17)|(w[t-2]<<15))^((w[t-2]>>>19)|(w[t-2]<<13))^(w[t-2]>>>10);
        w[t] = (w[t-16] + s0 + w[t-7] + s1) | 0;
      }
      var a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
      for (var t = 0; t < 64; t++) {
        var S1 = ((e>>>6)|(e<<26))^((e>>>11)|(e<<21))^((e>>>25)|(e<<7));
        var ch = (e&f)^((~e)&g);
        var temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
        var S0 = ((a>>>2)|(a<<30))^((a>>>13)|(a<<19))^((a>>>22)|(a<<10));
        var maj = (a&b)^(a&c)^(b&c);
        var temp2 = (S0 + maj) | 0;
        h=g; g=f; f=e; e=(d+temp1)|0; d=c; c=b; b=a; a=(temp1+temp2)|0;
      }
      H[0]=(H[0]+a)|0; H[1]=(H[1]+b)|0; H[2]=(H[2]+c)|0; H[3]=(H[3]+d)|0;
      H[4]=(H[4]+e)|0; H[5]=(H[5]+f)|0; H[6]=(H[6]+g)|0; H[7]=(H[7]+h)|0;
    }
    var out = [];
    for (var i = 0; i < 8; i++) {
      out.push((H[i]>>>24)&0xff, (H[i]>>>16)&0xff, (H[i]>>>8)&0xff, H[i]&0xff);
    }
    return out;
  },
  base64Encode: function (bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i] & 0xff);
    return btoa(bin);
  },
  base64Decode: function (b64) {
    var bin = atob(b64);
    var out = [];
    for (var i = 0; i < bin.length; i++) out.push(bin.charCodeAt(i));
    return out;
  },
  newBlob: function (data, mime, name) {
    var bytes = typeof data === 'string' ? Array.from(new TextEncoder().encode(data)) : data;
    return {
      _bytes: bytes, _mime: mime, _name: name || 'file',
      getBytes: function () { return this._bytes; },
      setName: function (n) { this._name = n; },
      getAs: function () { return this; }
    };
  }
};
var HtmlService = {
  XFrameOptionsMode: { DEFAULT: 'DEFAULT' },
  createHtmlOutput: function (html) {
    return {
      getAs: function (mime) { return Utilities.newBlob(html, mime, 'doc.pdf'); }
    };
  }
};
var DriveApp = (function () {
  var folders = {};
  var files = {};
  var seq = 1;
  function makeFolder(id, name) {
    var f = {
      id: id, name: name,
      getId: function () { return id; },
      createFolder: function (subName) {
        if (window.__MOCK_DRIVE_FAIL) throw new Error('MOCK_DRIVE_OUTAGE');
        var sid = 'DRV_FLD_' + (seq++);
        folders[sid] = makeFolder(sid, subName);
        return folders[sid];
      },
      createFile: function (blob) {
        if (window.__MOCK_DRIVE_FAIL) throw new Error('MOCK_DRIVE_OUTAGE');
        var fid = 'DRV_FILE_' + (seq++);
        files[fid] = { id: fid, blob: blob, getId: function () { return fid; }, getSize: function () { return blob.getBytes().length; }, getBlob: function () { return blob; } };
        return files[fid];
      }
    };
    return f;
  }
  return {
    createFolder: function (name) {
      if (window.__MOCK_DRIVE_FAIL) throw new Error('MOCK_DRIVE_OUTAGE');
      var id = 'DRV_FLD_' + (seq++);
      folders[id] = makeFolder(id, name);
      return folders[id];
    },
    getFolderById: function (id) {
      if (window.__MOCK_DRIVE_FAIL) throw new Error('MOCK_DRIVE_OUTAGE');
      if (!folders[id]) throw new Error('Folder not found: ' + id);
      return folders[id];
    },
    getFileById: function (id) {
      if (window.__MOCK_DRIVE_FAIL) throw new Error('MOCK_DRIVE_OUTAGE');
      if (!files[id]) throw new Error('File not found: ' + id);
      return files[id];
    }
  };
})();
var SpreadsheetApp = (function () {
  var activeSs = null;
  function makeSheet(name) {
    var rows = [];
    return {
      getName: function () { return name; },
      setFrozenRows: function () {},
      getLastRow: function () { return rows.length; },
      getLastColumn: function () { return rows.length ? rows[0].length : 0; },
      appendRow: function (arr) { rows.push(arr.slice()); },
      deleteRow: function (r1) { rows.splice(r1 - 1, 1); },
      getRange: function (r, c, nr, nc) {
        return {
          getValues: function () {
            var out = [];
            for (var i = 0; i < nr; i++) {
              var row = rows[r - 1 + i] || [];
              out.push(row.slice(c - 1, c - 1 + nc));
            }
            return out;
          },
          setValues: function (vals) {
            for (var i = 0; i < vals.length; i++) {
              var idx = r - 1 + i;
              while (rows.length <= idx) rows.push([]);
              for (var j = 0; j < vals[i].length; j++) {
                rows[idx][c - 1 + j] = vals[i][j];
              }
            }
          }
        };
      }
    };
  }
  function makeSs(id) {
    var sheets = [];
    return {
      getId: function () { return id; },
      getSheets: function () { return sheets; },
      getSheetByName: function (n) { return sheets.filter(function (s) { return s.getName() === n; })[0] || null; },
      insertSheet: function (n) { var s = makeSheet(n); sheets.push(s); return s; }
    };
  }
  return {
    getActiveSpreadsheet: function () { return activeSs; },
    openById: function (id) { return activeSs; },
    create: function () { activeSs = makeSs('MOCK_SS_1'); return activeSs; }
  };
})();
'@

$scripts = $gasMock + "`n"
foreach ($f in $backendFiles) {
  $scripts += "`n// === " + $f.Name + " ===`n" + (Get-Content -Raw $f.FullName) + "`n"
}
$scripts += "`n// === test_suite.js ===`n" + (Get-Content -Raw (Join-Path $root 'tests\test_suite.js'))

$html = @"
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>VGT Test Runner</title></head>
<body>
<pre id="out"></pre>
<script>
$scripts
var res = runAllTests();
var passed = res.filter(function(r){ return r.ok; }).length;
var failed = res.length - passed;
var lines = res.map(function(r){ return (r.ok ? '[PASS] ' : '[FAIL] ') + r.name + (r.error ? ' -> ' + r.error : ''); });
lines.push('SUMMARY: ' + passed + '/' + res.length + ' passed, ' + failed + ' failed.');
document.getElementById('out').textContent = lines.join('\n');
document.title = 'DONE:' + passed + ':' + failed;
</script>
</body>
</html>
"@

$runnerPath = Join-Path $root 'tests\runner.html'
Set-Content -Path $runnerPath -Value $html -Encoding UTF8

$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
& $chrome --headless --disable-gpu --dump-dom ("file:///" + ($runnerPath -replace '\\','/')) 2>$null
