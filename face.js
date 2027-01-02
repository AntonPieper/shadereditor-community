// What stands in for the phone's cameras: a drawn face.
/** Upright, as the picture of a phone's camera is. */
const WIDTH = 480;
const HEIGHT = 640;
export function drawFace() {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext('2d');
    if (!context)
        throw new Error('no 2D canvas');
    drawRoom(context);
    drawHead(context, WIDTH / 2, HEIGHT * 0.45);
    drawColourBars(context);
    return canvas;
}
function drawRoom(context) {
    const background = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
    background.addColorStop(0, '#2b4a6b');
    background.addColorStop(1, '#8a6a4a');
    context.fillStyle = background;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.strokeStyle = 'rgba(255,255,255,.35)';
    context.lineWidth = 1;
    const line = (fromX, fromY, toX, toY) => {
        context.beginPath();
        context.moveTo(fromX, fromY);
        context.lineTo(toX, toY);
        context.stroke();
    };
    for (let x = 0; x <= WIDTH; x += 40)
        line(x, 0, x, HEIGHT);
    for (let y = 0; y <= HEIGHT; y += 40)
        line(0, y, WIDTH, y);
}
function drawHead(context, x, y) {
    // Any angle of a full turn or more closes an ellipse.
    const FULL = 7;
    const fillEllipse = (colour, centreX, centreY, radiusX, radiusY, from = 0, to = FULL) => {
        context.fillStyle = colour;
        context.beginPath();
        context.ellipse(centreX, centreY, radiusX, radiusY, 0, from, to);
        context.fill();
    };
    fillEllipse('#e8b58f', x, y, 105, 135);
    fillEllipse('#3a2a22', x, y - 95, 110, 60, Math.PI, 0); // hair
    for (const eye of [x - 45, x + 45])
        fillEllipse('#fff', eye, y - 15, 22, 14);
    for (const eye of [x - 45, x + 45]) {
        context.fillStyle = '#222';
        context.beginPath();
        context.arc(eye, y - 15, 8, 0, FULL);
        context.fill();
    }
    context.strokeStyle = '#a04030';
    context.lineWidth = 6;
    context.beginPath();
    context.arc(x, y + 45, 45, 0.15 * Math.PI, 0.85 * Math.PI);
    context.stroke();
}
function drawColourBars(context) {
    const colours = ['#e33', '#fb2', '#3c4', '#2bd', '#44e', '#b4d'];
    const width = WIDTH / colours.length;
    for (const [i, colour] of colours.entries()) {
        context.fillStyle = colour;
        context.fillRect(i * width, HEIGHT - 40, width, 40);
    }
}
