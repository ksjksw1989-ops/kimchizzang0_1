(function () {
  "use strict";

  var textInput = document.getElementById("textInput");
  var logoInput = document.getElementById("logoInput");
  var clearLogoBtn = document.getElementById("clearLogoBtn");
  var fgColor = document.getElementById("fgColor");
  var bgColor = document.getElementById("bgColor");
  var sizeSelect = document.getElementById("sizeSelect");
  var generateBtn = document.getElementById("generateBtn");
  var downloadBtn = document.getElementById("downloadBtn");
  var resultArea = document.getElementById("resultArea");
  var errorMsg = document.getElementById("errorMsg");
  var canvas = document.getElementById("qrCanvas");

  var logoImage = null;

  logoInput.addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (evt) {
      var img = new Image();
      img.onload = function () {
        logoImage = img;
      };
      img.src = evt.target.result;
    };
    reader.readAsDataURL(file);
  });

  clearLogoBtn.addEventListener("click", function () {
    logoImage = null;
    logoInput.value = "";
  });

  function showError(message) {
    errorMsg.textContent = message;
    errorMsg.hidden = false;
    resultArea.hidden = true;
  }

  function hideError() {
    errorMsg.hidden = true;
  }

  function drawQR() {
    var text = textInput.value.trim();
    if (!text) {
      showError("이름, URL 또는 텍스트를 입력해주세요.");
      return;
    }

    var matrix;
    try {
      matrix = window.MiniQR.encode(text);
    } catch (err) {
      showError(err.message || "QR 코드를 생성하는 중 문제가 발생했습니다.");
      return;
    }

    hideError();

    var size = matrix.size;
    var canvasSize = parseInt(sizeSelect.value, 10);
    var quiet = 4; // 여백 모듈 수
    var totalModules = size + quiet * 2;
    var cell = canvasSize / totalModules;

    canvas.width = canvasSize;
    canvas.height = canvasSize;
    var ctx = canvas.getContext("2d");

    ctx.fillStyle = bgColor.value;
    ctx.fillRect(0, 0, canvasSize, canvasSize);

    ctx.fillStyle = fgColor.value;
    for (var r = 0; r < size; r++) {
      for (var c = 0; c < size; c++) {
        if (matrix.modules[r][c]) {
          var x = (c + quiet) * cell;
          var y = (r + quiet) * cell;
          ctx.fillRect(x, y, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }

    if (logoImage) {
      var logoRatio = 0.22;
      var logoSize = canvasSize * logoRatio;
      var logoX = (canvasSize - logoSize) / 2;
      var logoY = (canvasSize - logoSize) / 2;
      var pad = logoSize * 0.12;

      ctx.fillStyle = bgColor.value;
      ctx.fillRect(logoX - pad, logoY - pad, logoSize + pad * 2, logoSize + pad * 2);
      ctx.drawImage(logoImage, logoX, logoY, logoSize, logoSize);
    }

    resultArea.hidden = false;
  }

  generateBtn.addEventListener("click", drawQR);
  textInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") drawQR();
  });

  downloadBtn.addEventListener("click", function () {
    var link = document.createElement("a");
    link.download = "qrcode.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  });
})();
