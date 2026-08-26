/*
 * 최소 QR 코드 인코더 (Byte 모드, UTF-8 지원)
 * ISO/IEC 18004 표준 알고리즘을 기반으로 직접 구현한 순수 JS 모듈입니다.
 * 외부 네트워크 요청 없이 브라우저에서 완전히 오프라인으로 동작합니다.
 */
(function (global) {
  "use strict";

  // ---- Galois Field (GF 256) 연산 테이블 ----
  var EXP_TABLE = new Array(256);
  var LOG_TABLE = new Array(256);
  (function () {
    for (var i = 0; i < 8; i++) EXP_TABLE[i] = 1 << i;
    for (var i = 8; i < 256; i++) {
      EXP_TABLE[i] =
        EXP_TABLE[i - 4] ^
        EXP_TABLE[i - 5] ^
        EXP_TABLE[i - 6] ^
        EXP_TABLE[i - 8];
    }
    for (var i = 0; i < 255; i++) LOG_TABLE[EXP_TABLE[i]] = i;
  })();

  function gexp(n) {
    while (n < 0) n += 255;
    while (n >= 256) n -= 255;
    return EXP_TABLE[n];
  }
  function glog(n) {
    if (n < 1) throw new Error("glog(" + n + ")");
    return LOG_TABLE[n];
  }

  function Polynomial(num, shift) {
    var offset = 0;
    while (offset < num.length && num[offset] === 0) offset++;
    this.num = new Array(num.length - offset + (shift || 0));
    for (var i = 0; i < num.length - offset; i++) this.num[i] = num[i + offset];
  }
  Polynomial.prototype.get = function (i) { return this.num[i]; };
  Polynomial.prototype.getLength = function () { return this.num.length; };
  Polynomial.prototype.multiply = function (e) {
    var num = new Array(this.getLength() + e.getLength() - 1).fill(0);
    for (var i = 0; i < this.getLength(); i++) {
      for (var j = 0; j < e.getLength(); j++) {
        num[i + j] ^= gexp(glog(this.get(i)) + glog(e.get(j)));
      }
    }
    return new Polynomial(num, 0);
  };
  Polynomial.prototype.mod = function (e) {
    if (this.getLength() - e.getLength() < 0) return this;
    var ratio = glog(this.get(0)) - glog(e.get(0));
    var num = this.num.slice();
    for (var i = 0; i < e.getLength(); i++) {
      num[i] ^= gexp(glog(e.get(i)) + ratio);
    }
    return new Polynomial(num, 0).mod(e);
  };

  function errorCorrectPolynomial(errorCorrectLength) {
    var a = new Polynomial([1], 0);
    for (var i = 0; i < errorCorrectLength; i++) {
      a = a.multiply(new Polynomial([1, gexp(i)], 0));
    }
    return a;
  }

  // EC 레벨 M 기준 버전 1~13의 [총 코드워드, 블록그룹1 개수, 데이터코드워드1, 블록그룹2 개수, 데이터코드워드2].
  // 블록당 오류정정 코드워드 수는 (총 코드워드 - 총 데이터 코드워드) / 블록 수로 계산한다.
  var RSBLOCK_M = [
    [26, 1, 16, 0, 0],
    [44, 1, 28, 0, 0],
    [70, 1, 44, 0, 0],
    [100, 2, 32, 0, 0],
    [134, 2, 43, 0, 0],
    [172, 4, 27, 0, 0],
    [196, 4, 31, 0, 0],
    [242, 2, 38, 2, 39],
    [292, 3, 36, 2, 37],
    [346, 4, 43, 1, 44],
    [404, 1, 50, 4, 51],
    [466, 6, 36, 2, 37],
    [523, 8, 37, 1, 38],
  ];

  var ALIGNMENT_PATTERN_POS = [
    [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54],
    [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74],
    [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90],
    [6, 28, 50, 72, 94], [6, 26, 50, 74, 98], [6, 30, 54, 78, 102],
    [6, 28, 54, 80, 106], [6, 32, 58, 84, 110], [6, 30, 58, 86, 114],
    [6, 34, 62, 90, 118], [6, 26, 50, 74, 98, 122], [6, 30, 54, 78, 102, 126],
    [6, 26, 52, 78, 104, 130], [6, 30, 56, 82, 108, 134], [6, 34, 60, 86, 112, 138],
    [6, 30, 58, 86, 114, 142], [6, 34, 62, 90, 118, 146], [6, 30, 54, 78, 102, 126, 150],
    [6, 24, 50, 76, 102, 128, 154], [6, 28, 54, 80, 106, 132, 158],
    [6, 32, 58, 84, 110, 136, 162], [6, 26, 54, 82, 110, 138, 166],
    [6, 30, 58, 86, 114, 142, 170],
  ];

  function utf8Bytes(str) {
    var bytes = [];
    for (var i = 0; i < str.length; i++) {
      var code = str.codePointAt(i);
      if (code > 0xffff) i++; // surrogate pair 처리
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code < 0x10000) {
        bytes.push(
          0xe0 | (code >> 12),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      } else {
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      }
    }
    return bytes;
  }

  // 버전 14 이상은 블록 구성표를 검증하지 못해 오류정정 코드워드 수가 어긋날 수 있으므로,
  // 정확성이 확인된 버전 1~13(최대 약 330바이트)까지만 지원한다.
  var MAX_SUPPORTED_VERSION = 13;

  function chooseVersion(byteLength) {
    for (var v = 1; v <= MAX_SUPPORTED_VERSION; v++) {
      var row = RSBLOCK_M[v - 1];
      var totalData = row[1] * row[2] + row[3] * row[4];
      // 문자수 지시자 길이: v<=9 -> 8bit, else 16bit ; mode(4bit) 포함해 대략 여유 계산
      var ccBits = v <= 9 ? 8 : 16;
      var headerBits = 4 + ccBits;
      var capacityBits = totalData * 8 - headerBits;
      if (byteLength * 8 <= capacityBits) return v;
    }
    throw new Error("입력한 내용이 너무 길어요. 조금 더 짧게 입력해주세요 (최대 약 330바이트).");
  }

  function createData(version, dataBytes) {
    var row = RSBLOCK_M[version - 1];
    var totalDataCodewords = row[1] * row[2] + row[3] * row[4];
    var ccBits = version <= 9 ? 8 : 16;

    var bits = [];
    function put(val, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    }

    put(0b0100, 4); // Byte mode indicator
    put(dataBytes.length, ccBits);
    for (var i = 0; i < dataBytes.length; i++) put(dataBytes[i], 8);

    // terminator
    put(0, 4);
    // byte 경계 맞추기
    while (bits.length % 8 !== 0) bits.push(0);

    var dataCodewordsArr = [];
    for (var i = 0; i < bits.length; i += 8) {
      var byte = 0;
      for (var j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      dataCodewordsArr.push(byte);
    }

    // 패딩 바이트(0xEC, 0x11 반복)로 totalDataCodewords 채우기
    var padIndex = 0;
    var padBytes = [0xec, 0x11];
    while (dataCodewordsArr.length < totalDataCodewords) {
      dataCodewordsArr.push(padBytes[padIndex % 2]);
      padIndex++;
    }

    return dataCodewordsArr;
  }

  function createBytes(dataCodewords, version) {
    var row = RSBLOCK_M[version - 1];
    var blockDefs = [];
    if (row[1] > 0) for (var i = 0; i < row[1]; i++) blockDefs.push(row[2]);
    if (row[3] > 0) for (var i = 0; i < row[3]; i++) blockDefs.push(row[4]);
    var totalDataCodewords = row[1] * row[2] + row[3] * row[4];
    // 총 코드워드(row[0])에서 데이터 코드워드를 뺀 나머지를 블록 수로 나눠
    // 블록당 오류정정 코드워드 수를 구한다.
    var ecCount = (row[0] - totalDataCodewords) / blockDefs.length;

    var offset = 0;
    var dcdata = [];
    var ecdata = [];
    var rsPoly = errorCorrectPolynomial(ecCount);

    for (var b = 0; b < blockDefs.length; b++) {
      var dcLen = blockDefs[b];
      var dc = dataCodewords.slice(offset, offset + dcLen);
      offset += dcLen;
      dcdata.push(dc);

      var rawPoly = new Polynomial(dc, ecCount);
      var modPoly = rawPoly.mod(rsPoly);
      var ec = new Array(ecCount).fill(0);
      for (var i = 0; i < ec.length; i++) {
        var modIndex = i + modPoly.getLength() - ec.length;
        ec[i] = modIndex >= 0 ? modPoly.get(modIndex) : 0;
      }
      ecdata.push(ec);
    }

    var maxDc = 0;
    for (var b = 0; b < dcdata.length; b++) maxDc = Math.max(maxDc, dcdata[b].length);

    var result = [];
    for (var i = 0; i < maxDc; i++) {
      for (var b = 0; b < dcdata.length; b++) {
        if (i < dcdata[b].length) result.push(dcdata[b][i]);
      }
    }
    for (var i = 0; i < ecCount; i++) {
      for (var b = 0; b < ecdata.length; b++) {
        result.push(ecdata[b][i]);
      }
    }
    return result;
  }

  function QRMatrix(version) {
    this.version = version;
    this.size = version * 4 + 17;
    this.modules = [];
    for (var i = 0; i < this.size; i++) {
      this.modules.push(new Array(this.size).fill(null));
    }
    this.reserved = [];
    for (var i = 0; i < this.size; i++) {
      this.reserved.push(new Array(this.size).fill(false));
    }
  }
  QRMatrix.prototype.set = function (r, c, val, reserve) {
    if (r < 0 || r >= this.size || c < 0 || c >= this.size) return;
    this.modules[r][c] = val;
    if (reserve) this.reserved[r][c] = true;
  };
  QRMatrix.prototype.isReserved = function (r, c) {
    return this.reserved[r][c];
  };

  function placeFinder(m, r, c) {
    for (var dr = -1; dr <= 7; dr++) {
      for (var dc = -1; dc <= 7; dc++) {
        var rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= m.size || cc < 0 || cc >= m.size) continue;
        var isDark =
          (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) ||
          (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6)) ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
        m.set(rr, cc, isDark, true);
      }
    }
  }

  function placeAlignment(m, r, c) {
    for (var dr = -2; dr <= 2; dr++) {
      for (var dc = -2; dc <= 2; dc++) {
        var isDark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        m.set(r + dr, c + dc, isDark, true);
      }
    }
  }

  function placeTiming(m) {
    for (var i = 8; i < m.size - 8; i++) {
      if (!m.isReserved(6, i)) m.set(6, i, i % 2 === 0, true);
      if (!m.isReserved(i, 6)) m.set(i, 6, i % 2 === 0, true);
    }
  }

  function placeFormatInfo(m, maskPattern) {
    // EC level M => bits '00'
    var ecBits = 0b00;
    var data = (ecBits << 3) | maskPattern;
    var g15 = 0b10100110111;
    var g15Mask = 0b101010000010010;
    var d = data << 10;
    for (var i = 4; i >= 0; i--) {
      if (d & (1 << (i + 10))) d ^= g15 << i;
    }
    var bits = ((data << 10) | d) ^ g15Mask;

    for (var i = 0; i <= 5; i++) m.set(8, i, ((bits >> i) & 1) === 1, true);
    m.set(8, 7, ((bits >> 6) & 1) === 1, true);
    m.set(8, 8, ((bits >> 7) & 1) === 1, true);
    m.set(7, 8, ((bits >> 8) & 1) === 1, true);
    for (var i = 9; i <= 14; i++) m.set(14 - i, 8, ((bits >> i) & 1) === 1, true);
    for (var i = 0; i <= 6; i++) m.set(m.size - 1 - i, 8, ((bits >> i) & 1) === 1, true);
    m.set(m.size - 7, 8, ((bits >> 7) & 1) === 1, true);
    for (var i = 8; i <= 14; i++) m.set(8, m.size - 15 + i, ((bits >> i) & 1) === 1, true);
    m.set(8, m.size - 8, true, true);
  }

  function placeVersionInfo(m) {
    if (m.version < 7) return;
    var g18 = 0b1111100100101;
    var d = m.version << 12;
    for (var i = 5; i >= 0; i--) {
      if (d & (1 << (i + 12))) d ^= g18 << i;
    }
    var bits = (m.version << 12) | d;
    for (var i = 0; i < 18; i++) {
      var val = ((bits >> i) & 1) === 1;
      var row = Math.floor(i / 3);
      var col = (i % 3) + m.size - 11;
      m.set(row, col, val, true);
      m.set(col, row, val, true);
    }
  }

  function maskFn(pattern, r, c) {
    switch (pattern) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
    return false;
  }

  function placeData(m, bytes) {
    var bitIndex = 0;
    var byteIndex = 0;
    var bitLength = bytes.length * 8;
    var dir = -1;
    var row = m.size - 1;

    for (var col = m.size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      while (true) {
        for (var c = 0; c < 2; c++) {
          var cc = col - c;
          if (!m.isReserved(row, cc)) {
            var dark = false;
            if (byteIndex < bytes.length) {
              dark = ((bytes[byteIndex] >>> (7 - bitIndex)) & 1) === 1;
            }
            m.set(row, cc, dark);
            bitIndex++;
            if (bitIndex === 8) { bitIndex = 0; byteIndex++; }
          }
        }
        row += dir;
        if (row < 0 || row >= m.size) {
          row -= dir;
          dir = -dir;
          break;
        }
      }
    }
  }

  function applyMask(m, pattern) {
    for (var r = 0; r < m.size; r++) {
      for (var c = 0; c < m.size; c++) {
        if (m.isReserved(r, c)) continue;
        if (maskFn(pattern, r, c)) {
          m.modules[r][c] = !m.modules[r][c];
        }
      }
    }
  }

  function penaltyScore(m) {
    var size = m.size;
    var score = 0;

    // Rule 1: 연속된 같은 색
    for (var r = 0; r < size; r++) {
      var run = 1;
      for (var c = 1; c < size; c++) {
        if (m.modules[r][c] === m.modules[r][c - 1]) {
          run++;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (var c = 0; c < size; c++) {
      var run = 1;
      for (var r = 1; r < size; r++) {
        if (m.modules[r][c] === m.modules[r - 1][c]) {
          run++;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }

    // Rule 2: 2x2 블록
    for (var r = 0; r < size - 1; r++) {
      for (var c = 0; c < size - 1; c++) {
        var v = m.modules[r][c];
        if (
          v === m.modules[r][c + 1] &&
          v === m.modules[r + 1][c] &&
          v === m.modules[r + 1][c + 1]
        ) {
          score += 3;
        }
      }
    }

    // Rule 3: 1:1:3:1:1 패턴
    var patternDark = [true, false, true, true, true, false, true];
    var patternLight = [false, true, false, false, false, true, false];
    function matchesAt(arr, idx) {
      for (var k = 0; k < 7; k++) {
        if (arr[idx + k] !== patternDark[k]) return false;
      }
      return true;
    }
    for (var r = 0; r < size; r++) {
      var arr = m.modules[r];
      for (var c = 0; c <= size - 7; c++) {
        if (matchesAt(arr, c)) score += 40;
      }
    }
    for (var c = 0; c < size; c++) {
      var arr = [];
      for (var r = 0; r < size; r++) arr.push(m.modules[r][c]);
      for (var r = 0; r <= size - 7; r++) {
        if (matchesAt(arr, r)) score += 40;
      }
    }

    // Rule 4: 어두운 모듈 비율
    var dark = 0;
    for (var r = 0; r < size; r++)
      for (var c = 0; c < size; c++) if (m.modules[r][c]) dark++;
    var ratio = (dark * 100) / (size * size);
    var prev5 = Math.abs(Math.floor(ratio / 5) * 5 - 50) / 5;
    var next5 = Math.abs(Math.floor(ratio / 5) * 5 + 5 - 50) / 5;
    score += Math.min(prev5, next5) * 10;

    return score;
  }

  function buildMatrix(version, bytes) {
    var m = new QRMatrix(version);
    placeFinder(m, 0, 0);
    placeFinder(m, 0, m.size - 7);
    placeFinder(m, m.size - 7, 0);

    var alignPos = ALIGNMENT_PATTERN_POS[version - 1];
    for (var i = 0; i < alignPos.length; i++) {
      for (var j = 0; j < alignPos.length; j++) {
        var r = alignPos[i], c = alignPos[j];
        // finder 패턴과 겹치는 위치는 건너뜀
        if (
          (r < 9 && c < 9) ||
          (r < 9 && c > m.size - 9) ||
          (r > m.size - 9 && c < 9)
        ) continue;
        placeAlignment(m, r, c);
      }
    }

    placeTiming(m);

    // dark module
    m.set(m.size - 8, 8, true, true);

    // format/version info 영역 예약(값은 이후 채움)
    for (var i = 0; i <= 8; i++) {
      if (!m.reserved[8][i]) m.set(8, i, false, true);
      if (!m.reserved[i][8]) m.set(i, 8, false, true);
    }
    for (var i = 0; i < 8; i++) {
      m.set(8, m.size - 1 - i, false, true);
      m.set(m.size - 1 - i, 8, false, true);
    }
    placeVersionInfo(m);

    placeData(m, bytes);

    var bestPattern = 0;
    var bestScore = Infinity;
    var bestSnapshot = null;
    for (var p = 0; p < 8; p++) {
      var clone = new QRMatrix(version);
      clone.modules = m.modules.map(function (row) { return row.slice(); });
      clone.reserved = m.reserved.map(function (row) { return row.slice(); });
      applyMask(clone, p);
      placeFormatInfo(clone, p);
      var score = penaltyScore(clone);
      if (score < bestScore) {
        bestScore = score;
        bestPattern = p;
        bestSnapshot = clone;
      }
    }

    return bestSnapshot;
  }

  function encode(text) {
    var bytes = utf8Bytes(text);
    var version = chooseVersion(bytes.length);
    var dataCodewords = createData(version, bytes);
    var finalBytes = createBytes(dataCodewords, version);
    var matrix = buildMatrix(version, finalBytes);
    return matrix;
  }

  global.MiniQR = { encode: encode };
})(typeof window !== "undefined" ? window : this);
