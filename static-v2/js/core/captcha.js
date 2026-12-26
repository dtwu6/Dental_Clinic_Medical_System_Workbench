/* 图形验证码（演示用，客户端生成） */
const CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function createCaptcha(canvas, { size = 4 } = {}) {
  const W = 108;
  const H = 48;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const ctx = canvas.getContext("2d");
  let code = "";

  function draw() {
    code = Array.from({ length: size }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join("");
    canvas.dataset.code = code;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#f2fbf9");
    g.addColorStop(1, "#eef4ff");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    /* 干扰线 */
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.strokeStyle = `rgba(${0 + Math.random() * 80 | 0}, ${160 + Math.random() * 60 | 0}, ${180 + Math.random() * 50 | 0}, .35)`;
      ctx.lineWidth = 1;
      ctx.moveTo(Math.random() * W, Math.random() * H);
      ctx.quadraticCurveTo(Math.random() * W, Math.random() * H, Math.random() * W, Math.random() * H);
      ctx.stroke();
    }
    /* 噪点 */
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = `rgba(100, 116, 139, ${Math.random() * 0.28 + 0.06})`;
      ctx.beginPath();
      ctx.arc(Math.random() * W, Math.random() * H, Math.random() * 1.4 + 0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    const colors = ["#00806f", "#0f766e", "#1570ef", "#7c3aed"];
    code.split("").forEach((ch, i) => {
      ctx.save();
      ctx.translate(14 + i * 25, H / 2 + 1);
      ctx.rotate((Math.random() - 0.5) * 0.42);
      ctx.font = '700 23px "Inter", "PingFang SC", sans-serif';
      ctx.fillStyle = colors[i % colors.length];
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
  }

  canvas.addEventListener("click", draw);
  canvas.title = "点击更换验证码";
  draw();

  return {
    get code() {
      return code;
    },
    refresh: draw,
    check(value) {
      return String(value || "").trim().toUpperCase() === code;
    },
  };
}
