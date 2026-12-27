// Marker trail that follows the mouse, same as on my portfolio site.
const canvas = document.getElementById("trail");
const pen = canvas.getContext("2d");
const colors = ["#2156d8", "#e23a2e", "#178a45", "#e07b0c", "#7a3fd1"];
const LIFE = 650; // how long each stroke stays, in milliseconds
const points = [];
let moves = 0;
let drawing = false;

function resize() {
  const scale = window.devicePixelRatio || 1;
  canvas.width = innerWidth * scale;
  canvas.height = innerHeight * scale;
  canvas.style.width = innerWidth + "px";
  canvas.style.height = innerHeight + "px";
  pen.setTransform(scale, 0, 0, scale, 0, 0);
}

function draw() {
  const now = performance.now();
  pen.clearRect(0, 0, innerWidth, innerHeight);
  while (points.length > 0 && now - points[0].time > LIFE) points.shift();
  pen.lineCap = "round";
  for (let i = 1; i < points.length; i++) {
    const left = 1 - (now - points[i].time) / LIFE;
    pen.globalAlpha = Math.max(0, left) * 0.85;
    pen.strokeStyle = points[i].color;
    pen.lineWidth = 2 + left * 5;
    pen.beginPath();
    pen.moveTo(points[i - 1].x, points[i - 1].y);
    pen.lineTo(points[i].x, points[i].y);
    pen.stroke();
  }
  drawing = points.length > 0;
  if (drawing) requestAnimationFrame(draw);
}

// Skip the trail on touch screens and for people who turned off animations.
const skip = matchMedia("(prefers-reduced-motion: reduce)").matches || matchMedia("(pointer: coarse)").matches;
if (!skip) {
  resize();
  addEventListener("resize", resize);
  addEventListener("pointermove", (event) => {
    moves += 1;
    const color = colors[Math.floor(moves / 25) % colors.length];
    points.push({ x: event.clientX, y: event.clientY, time: performance.now(), color });
    if (!drawing) {
      drawing = true;
      requestAnimationFrame(draw);
    }
  });
}
