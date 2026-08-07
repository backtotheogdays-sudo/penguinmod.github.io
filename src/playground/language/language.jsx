import React from 'react';
import ReactDOM from 'react-dom';
import bindAll from 'lodash.bindall';
import appTarget from '../app-target';
import { getInitialDarkMode } from '../../lib/tw-theme-hoc.jsx';
import { run, PenScriptError, STAGE_WIDTH, STAGE_HEIGHT } from './interpreter.js';
import EXAMPLES from './examples.js';
import styles from './language.css';

/* eslint-disable react/jsx-no-literals */

document.documentElement.lang = 'en';

const DEFAULT_CODE = `// Welcome to PenScript!
// A tiny Scratch-like language. Press Run.
pen color #6a4cff
pen size 3

repeat 6 {
  repeat 5 {
    move 120
    turn 144
  }
  turn 60
}

say "Hi from PenScript"`;

// Convert stage coordinates (origin center, y up) to canvas pixels.
const toCanvasX = x => x + STAGE_WIDTH / 2;
const toCanvasY = y => STAGE_HEIGHT / 2 - y;

class PenScript extends React.Component {
    constructor(props) {
        super(props);
        bindAll(this, [
            'setPenCanvas', 'setSpriteCanvas', 'handleRun', 'handleStop',
            'handleClear', 'handleCodeChange', 'handleSpeedChange', 'tick'
        ]);
        this.penCanvas = null;
        this.spriteCanvas = null;
        this.timer = null;
        this.ops = [];
        this.opIndex = 0;
        this.state = {
            code: DEFAULT_CODE,
            running: false,
            error: null,
            speed: 120 // ops per second
        };
    }
    componentWillUnmount() {
        this.stopTimer();
    }
    setPenCanvas(el) {
        this.penCanvas = el;
        this.setupCanvas(el);
    }
    setSpriteCanvas(el) {
        this.spriteCanvas = el;
        this.setupCanvas(el);
    }
    setupCanvas(el) {
        if (!el) return;
        const dpr = window.devicePixelRatio || 1;
        el.width = STAGE_WIDTH * dpr;
        el.height = STAGE_HEIGHT * dpr;
        const ctx = el.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
    }
    clearCanvas(canvas) {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
    }
    stopTimer() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    }
    handleCodeChange(e) {
        this.setState({ code: e.target.value });
    }
    handleSpeedChange(e) {
        this.setState({ speed: Number(e.target.value) });
    }
    handleClear() {
        this.handleStop();
        this.clearCanvas(this.penCanvas);
        this.clearCanvas(this.spriteCanvas);
        this.setState({ error: null });
    }
    handleStop() {
        this.stopTimer();
        this.setState({ running: false });
    }
    handleRun() {
        this.stopTimer();
        let result;
        try {
            result = run(this.state.code);
        } catch (err) {
            const message = err instanceof PenScriptError ? err.message : String(err && err.message || err);
            this.setState({ error: message, running: false });
            return;
        }
        this.clearCanvas(this.penCanvas);
        this.clearCanvas(this.spriteCanvas);
        this.ops = result.ops;
        this.opIndex = 0;
        this.setState({ error: null, running: true }, this.tick);
    }
    drawSprite(state) {
        const canvas = this.spriteCanvas;
        if (!canvas) return;
        this.clearCanvas(canvas);
        if (!state || !state.visible) return;
        const ctx = canvas.getContext('2d');
        const cx = toCanvasX(state.x);
        const cy = toCanvasY(state.y);
        // Heading vector in canvas space (dir 90 = right, 0 = up).
        const rad = state.dir * Math.PI / 180;
        const hx = Math.sin(rad);
        const hy = -Math.cos(rad);
        const px = -hy; // perpendicular
        const py = hx;
        const len = 14;
        const wid = 8;
        ctx.beginPath();
        ctx.moveTo(cx + hx * len, cy + hy * len);
        ctx.lineTo(cx - hx * 6 + px * wid, cy - hy * 6 + py * wid);
        ctx.lineTo(cx - hx * 6 - px * wid, cy - hy * 6 - py * wid);
        ctx.closePath();
        ctx.fillStyle = state.penColor || '#6a4cff';
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 1;
        ctx.fill();
        ctx.stroke();

        if (state.say) {
            ctx.font = '13px Helvetica, Arial, sans-serif';
            const text = state.say;
            const w = ctx.measureText(text).width + 16;
            const bx = Math.min(Math.max(cx + 12, 4), STAGE_WIDTH - w - 4);
            const by = Math.min(Math.max(cy - 34, 4), STAGE_HEIGHT - 30);
            ctx.fillStyle = 'rgba(255,255,255,0.95)';
            ctx.strokeStyle = 'rgba(0,0,0,0.15)';
            roundRect(ctx, bx, by, w, 24, 8);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#1a1f2b';
            ctx.fillText(text, bx + 8, by + 16);
        }
    }
    drawLine(op) {
        const ctx = this.penCanvas.getContext('2d');
        ctx.strokeStyle = op.color;
        ctx.lineWidth = op.size;
        ctx.beginPath();
        ctx.moveTo(toCanvasX(op.x1), toCanvasY(op.y1));
        ctx.lineTo(toCanvasX(op.x2), toCanvasY(op.y2));
        ctx.stroke();
    }
    tick() {
        // Fast mode: burn through many ops per frame; slow mode: one at a time.
        const { speed } = this.state;
        const instant = speed >= 500;
        const perTick = instant ? 500 : 1;
        let waitMs = 0;

        for (let n = 0; n < perTick; n++) {
            if (this.opIndex >= this.ops.length) {
                if (this.opIndex > 0) this.drawSprite(this.ops[this.ops.length - 1].state);
                this.setState({ running: false });
                this.timer = null;
                return;
            }
            const op = this.ops[this.opIndex];
            if (op.type === 'line') {
                this.drawLine(op);
            } else if (op.type === 'clear') {
                this.clearCanvas(this.penCanvas);
            } else if (op.type === 'wait') {
                waitMs = op.seconds * 1000;
            }
            this.opIndex++;
            if (op.type === 'wait') break;
        }

        const last = this.ops[Math.min(this.opIndex, this.ops.length) - 1];
        if (last) this.drawSprite(last.state);

        const delay = instant ? 0 : Math.max(waitMs, 1000 / Math.max(1, speed));
        this.timer = setTimeout(this.tick, delay);
    }
    loadExample(code) {
        this.handleStop();
        this.setState({ code, error: null });
    }
    render() {
        const { code, running, error, speed } = this.state;
        return (
            <div className={styles.page}>
                <header className={styles.header}>
                    <div className={styles.headerInner}>
                        <div>
                            <h1 className={styles.title}>PenScript</h1>
                            <p className={styles.subtitle}>
                                A tiny Scratch-like programming language. Write text
                                commands, press Run, and watch the sprite draw on the stage.
                            </p>
                        </div>
                        <a className={styles.backLink} href="index.html">
                            Back to PenguinMod
                        </a>
                    </div>
                </header>

                <div className={styles.layout}>
                    <section className={styles.panel}>
                        <div className={styles.panelHead}>
                            <span className={styles.panelTitle}>Code</span>
                            <div className={styles.examples}>
                                {EXAMPLES.map(ex => (
                                    <button
                                        key={ex.name}
                                        className={styles.exampleBtn}
                                        onClick={() => this.loadExample(ex.code)}
                                    >
                                        {ex.name}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <textarea
                            className={styles.editor}
                            value={code}
                            spellCheck={false}
                            onChange={this.handleCodeChange}
                            aria-label="PenScript code editor"
                        />
                        <div className={styles.toolbar}>
                            {running ? (
                                <button className={`${styles.btn} ${styles.btnStop}`} onClick={this.handleStop}>
                                    Stop
                                </button>
                            ) : (
                                <button className={`${styles.btn} ${styles.btnRun}`} onClick={this.handleRun}>
                                    Run
                                </button>
                            )}
                            <button className={`${styles.btn} ${styles.btnGhost}`} onClick={this.handleClear}>
                                Clear
                            </button>
                            <label className={styles.speed}>
                                Speed
                                <input
                                    type="range"
                                    min="10"
                                    max="500"
                                    step="10"
                                    value={speed}
                                    onChange={this.handleSpeedChange}
                                />
                                {speed >= 500 ? 'instant' : `${speed}/s`}
                            </label>
                        </div>
                        {error ? <pre className={styles.error}>{error}</pre> : null}
                    </section>

                    <section className={styles.panel}>
                        <div className={styles.panelHead}>
                            <span className={styles.panelTitle}>Stage</span>
                        </div>
                        <div className={styles.stageWrap}>
                            <div style={{ position: 'relative', width: STAGE_WIDTH, maxWidth: '100%' }}>
                                <canvas
                                    ref={this.setPenCanvas}
                                    className={styles.stage}
                                    style={{ position: 'relative', zIndex: 1 }}
                                />
                                <canvas
                                    ref={this.setSpriteCanvas}
                                    className={styles.stage}
                                    style={{
                                        position: 'absolute',
                                        top: 0,
                                        left: 0,
                                        zIndex: 2,
                                        background: 'transparent',
                                        border: 'none',
                                        boxShadow: 'none'
                                    }}
                                />
                            </div>
                        </div>
                    </section>
                </div>

                <section className={styles.docs}>
                    <h2>Language reference</h2>
                    <div className={styles.docGrid}>
                        <div className={styles.docCard}>
                            <h3>Motion</h3>
                            <ul>
                                <li><code>move 100</code> — move forward</li>
                                <li><code>turn 90</code> / <code>left 90</code> — rotate</li>
                                <li><code>point 90</code> — face a direction</li>
                                <li><code>goto 0 0</code> / <code>home</code></li>
                                <li><code>setx 50</code> <code>sety 50</code></li>
                                <li><code>changex 10</code> <code>changey 10</code></li>
                            </ul>
                        </div>
                        <div className={styles.docCard}>
                            <h3>Pen</h3>
                            <ul>
                                <li><code>pen down</code> / <code>pen up</code></li>
                                <li><code>pen color #ff0000</code></li>
                                <li><code>pen color blue</code></li>
                                <li><code>pen size 3</code></li>
                                <li><code>clear</code> — erase drawings</li>
                            </ul>
                        </div>
                        <div className={styles.docCard}>
                            <h3>Control</h3>
                            <ul>
                                <li><code>repeat 4 {'{ ... }'}</code></li>
                                <li><code>if x {'>'} 5 {'{ ... }'}</code></li>
                                <li><code>if ... {'{ }'} else {'{ }'}</code></li>
                                <li><code>wait 0.5</code> — pause seconds</li>
                            </ul>
                        </div>
                        <div className={styles.docCard}>
                            <h3>Variables &amp; looks</h3>
                            <ul>
                                <li><code>set n 4</code> — create a variable</li>
                                <li><code>change n 1</code> — add to it</li>
                                <li><code>say "hello"</code></li>
                                <li><code>show</code> / <code>hide</code> the sprite</li>
                            </ul>
                        </div>
                        <div className={styles.docCard}>
                            <h3>Math &amp; functions</h3>
                            <ul>
                                <li><code>+ - * / %</code> and parentheses</li>
                                <li><code>random(a, b)</code> <code>randint(a, b)</code></li>
                                <li><code>abs sqrt round floor ceil</code></li>
                                <li><code>sin cos min max</code></li>
                            </ul>
                        </div>
                        <div className={styles.docCard}>
                            <h3>Notes</h3>
                            <ul>
                                <li>Comments start with <code>//</code> or <code>#</code></li>
                                <li>Direction <code>90</code> points right, <code>0</code> is up</li>
                                <li>Built-in vars: <code>x</code> <code>y</code> <code>direction</code></li>
                            </ul>
                        </div>
                    </div>
                </section>
            </div>
        );
    }
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

document.body.setAttribute('theme', getInitialDarkMode() ? 'dark' : 'light');

ReactDOM.render(<PenScript />, appTarget);
