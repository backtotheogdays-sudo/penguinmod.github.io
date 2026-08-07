/**
 * PenScript - a small Scratch-like text scripting language.
 *
 * The language is intentionally tiny and beginner friendly: every statement
 * maps to a familiar Scratch "block" (motion, pen, looks, control). Running a
 * program produces a flat list of drawing "ops" that a player can animate on a
 * canvas stage one step at a time.
 *
 * This file is framework agnostic (no React) so it can be unit tested and
 * reused anywhere.
 */

const STAGE_WIDTH = 480;
const STAGE_HEIGHT = 360;

// Hard cap on executed statements so runaway loops can never freeze the tab.
const MAX_STEPS = 200000;

const NAMED_COLORS = {
    black: '#000000',
    white: '#ffffff',
    red: '#ff4757',
    orange: '#ffa502',
    yellow: '#ffd93b',
    green: '#2ed573',
    blue: '#4c97ff',
    purple: '#a55eea',
    pink: '#ff6b9d',
    cyan: '#22d3ee',
    gray: '#8a95a5',
    grey: '#8a95a5'
};

/* ------------------------------------------------------------------ */
/* Tokenizer                                                          */
/* ------------------------------------------------------------------ */

function tokenize(source) {
    const tokens = [];
    let line = 1;
    let i = 0;
    const src = source;

    const push = (type, value) => tokens.push({ type, value, line });

    while (i < src.length) {
        const c = src[i];

        // Newlines (track line numbers for error messages).
        if (c === '\n') {
            line++;
            i++;
            continue;
        }
        // Whitespace.
        if (c === ' ' || c === '\t' || c === '\r') {
            i++;
            continue;
        }
        // Line comments: // ... or # ...
        if ((c === '/' && src[i + 1] === '/') || c === '#') {
            if (c === '#' && /[0-9a-fA-F]/.test(src[i + 1] || '')) {
                // Could be a hex color like #ff0000 - read as color token.
                let j = i + 1;
                let hex = '';
                while (j < src.length && /[0-9a-fA-F]/.test(src[j])) {
                    hex += src[j];
                    j++;
                }
                if (hex.length === 3 || hex.length === 6) {
                    push('color', '#' + hex);
                    i = j;
                    continue;
                }
            }
            while (i < src.length && src[i] !== '\n') i++;
            continue;
        }
        // Strings.
        if (c === '"' || c === "'") {
            const quote = c;
            let str = '';
            i++;
            while (i < src.length && src[i] !== quote) {
                if (src[i] === '\\' && i + 1 < src.length) {
                    str += src[i + 1];
                    i += 2;
                } else {
                    str += src[i];
                    i++;
                }
            }
            i++; // closing quote
            push('string', str);
            continue;
        }
        // Numbers.
        if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
            let num = '';
            while (i < src.length && /[0-9.]/.test(src[i])) {
                num += src[i];
                i++;
            }
            push('number', parseFloat(num));
            continue;
        }
        // Identifiers / keywords.
        if (/[a-zA-Z_]/.test(c)) {
            let id = '';
            while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) {
                id += src[i];
                i++;
            }
            push('ident', id);
            continue;
        }
        // Operators / punctuation.
        if (c === '<' && src[i + 1] === '=') { push('op', '<='); i += 2; continue; }
        if (c === '>' && src[i + 1] === '=') { push('op', '>='); i += 2; continue; }
        if (c === '=' && src[i + 1] === '=') { push('op', '=='); i += 2; continue; }
        if (c === '!' && src[i + 1] === '=') { push('op', '!='); i += 2; continue; }
        if ('+-*/%<>='.includes(c)) { push('op', c); i++; continue; }
        if (c === '(') { push('lparen', '('); i++; continue; }
        if (c === ')') { push('rparen', ')'); i++; continue; }
        if (c === '{') { push('lbrace', '{'); i++; continue; }
        if (c === '}') { push('rbrace', '}'); i++; continue; }
        if (c === ',') { push('comma', ','); i++; continue; }

        throw new PenScriptError(`Unexpected character "${c}"`, line);
    }

    push('eof', null);
    return tokens;
}

/* ------------------------------------------------------------------ */
/* Parser (recursive descent -> AST)                                  */
/* ------------------------------------------------------------------ */

class PenScriptError extends Error {
    constructor(message, line) {
        super(line ? `Line ${line}: ${message}` : message);
        this.name = 'PenScriptError';
        this.line = line;
    }
}

// Commands that take a fixed number of expression/value arguments.
const KEYWORDS = new Set([
    'move', 'turn', 'right', 'left', 'point', 'goto', 'setx', 'sety',
    'changex', 'changey', 'pen', 'color', 'size', 'clear', 'stamp', 'say',
    'wait', 'set', 'change', 'repeat', 'if', 'home', 'show', 'hide'
]);

class Parser {
    constructor(tokens) {
        this.tokens = tokens;
        this.pos = 0;
    }
    peek(offset = 0) {
        return this.tokens[this.pos + offset];
    }
    next() {
        return this.tokens[this.pos++];
    }
    expect(type) {
        const t = this.next();
        if (t.type !== type) {
            throw new PenScriptError(`Expected ${type} but found "${t.value}"`, t.line);
        }
        return t;
    }

    parseProgram() {
        const body = [];
        while (this.peek().type !== 'eof') {
            body.push(this.parseStatement());
        }
        return { type: 'program', body };
    }

    parseBlock() {
        this.expect('lbrace');
        const body = [];
        while (this.peek().type !== 'rbrace') {
            if (this.peek().type === 'eof') {
                throw new PenScriptError('Missing closing "}"', this.peek().line);
            }
            body.push(this.parseStatement());
        }
        this.expect('rbrace');
        return body;
    }

    parseStatement() {
        const t = this.peek();
        if (t.type !== 'ident') {
            throw new PenScriptError(`Unexpected "${t.value}"`, t.line);
        }
        const cmd = t.value.toLowerCase();
        const line = t.line;
        this.next();

        switch (cmd) {
        case 'move':
            return { type: 'move', steps: this.parseExpr(), line };
        case 'turn':
        case 'right':
            return { type: 'turn', dir: 1, degrees: this.parseExpr(), line };
        case 'left':
            return { type: 'turn', dir: -1, degrees: this.parseExpr(), line };
        case 'point':
            return { type: 'point', degrees: this.parseExpr(), line };
        case 'goto':
            return { type: 'goto', x: this.parseExpr(), y: this.parseExpr(), line };
        case 'home':
            return { type: 'goto', x: lit(0), y: lit(0), line };
        case 'setx':
            return { type: 'setx', value: this.parseExpr(), line };
        case 'sety':
            return { type: 'sety', value: this.parseExpr(), line };
        case 'changex':
            return { type: 'changex', value: this.parseExpr(), line };
        case 'changey':
            return { type: 'changey', value: this.parseExpr(), line };
        case 'pen': {
            const sub = this.next();
            const word = String(sub.value).toLowerCase();
            if (word === 'down') return { type: 'pendown', line };
            if (word === 'up') return { type: 'penup', line };
            if (word === 'color') return { type: 'pencolor', value: this.parseColor(), line };
            if (word === 'size') return { type: 'pensize', value: this.parseExpr(), line };
            throw new PenScriptError(`Unknown pen command "${sub.value}"`, line);
        }
        case 'color':
            return { type: 'pencolor', value: this.parseColor(), line };
        case 'size':
            return { type: 'pensize', value: this.parseExpr(), line };
        case 'clear':
            return { type: 'clear', line };
        case 'stamp':
            return { type: 'stamp', line };
        case 'show':
            return { type: 'show', visible: true, line };
        case 'hide':
            return { type: 'show', visible: false, line };
        case 'say':
            return { type: 'say', value: this.parseValue(), line };
        case 'wait':
            return { type: 'wait', seconds: this.parseExpr(), line };
        case 'set': {
            const name = this.expect('ident').value;
            return { type: 'set', name, value: this.parseExpr(), line };
        }
        case 'change': {
            const name = this.expect('ident').value;
            return { type: 'change', name, value: this.parseExpr(), line };
        }
        case 'repeat':
            return { type: 'repeat', count: this.parseExpr(), body: this.parseBlock(), line };
        case 'if': {
            const cond = this.parseExpr();
            const body = this.parseBlock();
            let elseBody = null;
            if (this.peek().type === 'ident' && String(this.peek().value).toLowerCase() === 'else') {
                this.next();
                elseBody = this.parseBlock();
            }
            return { type: 'if', cond, body, elseBody, line };
        }
        default:
            throw new PenScriptError(`Unknown command "${cmd}"`, line);
        }
    }

    // A color argument: hex token, named color, or an expression string.
    parseColor() {
        const t = this.peek();
        if (t.type === 'color') {
            this.next();
            return { type: 'colorLiteral', value: t.value };
        }
        if (t.type === 'ident' && NAMED_COLORS[t.value.toLowerCase()]) {
            this.next();
            return { type: 'colorLiteral', value: NAMED_COLORS[t.value.toLowerCase()] };
        }
        if (t.type === 'string') {
            this.next();
            return { type: 'colorLiteral', value: t.value };
        }
        throw new PenScriptError(`Expected a color after "color"`, t.line);
    }

    // A value that can be a string or an expression (used by say).
    parseValue() {
        const t = this.peek();
        if (t.type === 'string') {
            this.next();
            return { type: 'stringLiteral', value: t.value };
        }
        return this.parseExpr();
    }

    /* ---- Expression parsing (precedence climbing) ---- */

    parseExpr() {
        return this.parseComparison();
    }
    parseComparison() {
        let left = this.parseAddSub();
        while (this.peek().type === 'op' && ['<', '>', '<=', '>=', '==', '!='].includes(this.peek().value)) {
            const op = this.next().value;
            const right = this.parseAddSub();
            left = { type: 'binary', op, left, right };
        }
        return left;
    }
    parseAddSub() {
        let left = this.parseMulDiv();
        while (this.peek().type === 'op' && ['+', '-'].includes(this.peek().value)) {
            const op = this.next().value;
            const right = this.parseMulDiv();
            left = { type: 'binary', op, left, right };
        }
        return left;
    }
    parseMulDiv() {
        let left = this.parseUnary();
        while (this.peek().type === 'op' && ['*', '/', '%'].includes(this.peek().value)) {
            const op = this.next().value;
            const right = this.parseUnary();
            left = { type: 'binary', op, left, right };
        }
        return left;
    }
    parseUnary() {
        if (this.peek().type === 'op' && this.peek().value === '-') {
            this.next();
            return { type: 'unary', op: '-', arg: this.parseUnary() };
        }
        return this.parsePrimary();
    }
    parsePrimary() {
        const t = this.peek();
        if (t.type === 'number') {
            this.next();
            return { type: 'number', value: t.value };
        }
        if (t.type === 'lparen') {
            this.next();
            const expr = this.parseExpr();
            this.expect('rparen');
            return expr;
        }
        if (t.type === 'ident') {
            const name = t.value.toLowerCase();
            // Built-in functions: random(a, b), abs(x), sqrt(x), sin(x)...
            if (this.peek(1) && this.peek(1).type === 'lparen') {
                this.next(); // name
                this.next(); // (
                const args = [];
                if (this.peek().type !== 'rparen') {
                    args.push(this.parseExpr());
                    while (this.peek().type === 'comma') {
                        this.next();
                        args.push(this.parseExpr());
                    }
                }
                this.expect('rparen');
                return { type: 'call', name, args };
            }
            this.next();
            return { type: 'variable', name: t.value };
        }
        throw new PenScriptError(`Unexpected "${t.value}" in expression`, t.line);
    }
}

function lit(value) {
    return { type: 'number', value };
}

/* ------------------------------------------------------------------ */
/* Interpreter -> ops                                                 */
/* ------------------------------------------------------------------ */

function normalizeHex(color) {
    if (typeof color !== 'string') return '#000000';
    let c = color.trim();
    if (c[0] === '#' && c.length === 4) {
        c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
    }
    return c;
}

function run(source) {
    const tokens = tokenize(source);
    const ast = new Parser(tokens).parseProgram();

    const ops = [];
    const vars = Object.create(null);
    let steps = 0;

    const turtle = {
        x: 0,
        y: 0,
        dir: 90, // Scratch: 90 = right, 0 = up
        penDown: true,
        penColor: '#4c97ff',
        penSize: 2,
        visible: true,
        say: ''
    };

    const snapshot = () => ({
        x: turtle.x,
        y: turtle.y,
        dir: turtle.dir,
        penDown: turtle.penDown,
        penColor: turtle.penColor,
        penSize: turtle.penSize,
        visible: turtle.visible,
        say: turtle.say
    });

    const emit = op => {
        op.state = snapshot();
        ops.push(op);
    };

    const evalExpr = node => {
        switch (node.type) {
        case 'number':
            return node.value;
        case 'stringLiteral':
            return node.value;
        case 'variable': {
            const key = node.name.toLowerCase();
            if (key in vars) return vars[key];
            // Fall back to a couple of read-only turtle properties.
            if (key === 'x') return turtle.x;
            if (key === 'y') return turtle.y;
            if (key === 'direction' || key === 'dir') return turtle.dir;
            return 0;
        }
        case 'unary':
            return -toNum(evalExpr(node.arg));
        case 'binary': {
            const a = evalExpr(node.left);
            const b = evalExpr(node.right);
            const na = toNum(a);
            const nb = toNum(b);
            switch (node.op) {
            case '+': return na + nb;
            case '-': return na - nb;
            case '*': return na * nb;
            case '/': return nb === 0 ? 0 : na / nb;
            case '%': return nb === 0 ? 0 : na % nb;
            case '<': return na < nb ? 1 : 0;
            case '>': return na > nb ? 1 : 0;
            case '<=': return na <= nb ? 1 : 0;
            case '>=': return na >= nb ? 1 : 0;
            case '==': return a === b || na === nb ? 1 : 0;
            case '!=': return a !== b && na !== nb ? 1 : 0;
            default: return 0;
            }
        }
        case 'call': {
            const args = node.args.map(a => toNum(evalExpr(a)));
            switch (node.name) {
            case 'random': {
                const [lo = 0, hi = 1] = args;
                return lo + Math.random() * (hi - lo);
            }
            case 'randint': {
                const [lo = 0, hi = 1] = args;
                return Math.floor(lo + Math.random() * (hi - lo + 1));
            }
            case 'abs': return Math.abs(args[0]);
            case 'sqrt': return Math.sqrt(Math.max(0, args[0]));
            case 'round': return Math.round(args[0]);
            case 'floor': return Math.floor(args[0]);
            case 'ceil': return Math.ceil(args[0]);
            case 'sin': return Math.sin(args[0] * Math.PI / 180);
            case 'cos': return Math.cos(args[0] * Math.PI / 180);
            case 'min': return Math.min(...args);
            case 'max': return Math.max(...args);
            default:
                throw new PenScriptError(`Unknown function "${node.name}"`);
            }
        }
        default:
            return 0;
        }
    };

    const num = node => toNum(evalExpr(node));

    const moveTo = (nx, ny) => {
        if (turtle.penDown) {
            emit({
                type: 'line',
                x1: turtle.x,
                y1: turtle.y,
                x2: nx,
                y2: ny,
                color: turtle.penColor,
                size: turtle.penSize
            });
        } else {
            emit({ type: 'move', x2: nx, y2: ny });
        }
        turtle.x = nx;
        turtle.y = ny;
    };

    const execBlock = body => {
        for (const stmt of body) {
            exec(stmt);
        }
    };

    const exec = stmt => {
        if (++steps > MAX_STEPS) {
            throw new PenScriptError('Program ran too long (possible infinite loop).');
        }
        switch (stmt.type) {
        case 'move': {
            const steps2 = num(stmt.steps);
            const rad = turtle.dir * Math.PI / 180;
            moveTo(turtle.x + steps2 * Math.sin(rad), turtle.y + steps2 * Math.cos(rad));
            break;
        }
        case 'turn':
            turtle.dir += stmt.dir * num(stmt.degrees);
            emit({ type: 'turn' });
            break;
        case 'point':
            turtle.dir = num(stmt.degrees);
            emit({ type: 'turn' });
            break;
        case 'goto':
            moveTo(num(stmt.x), num(stmt.y));
            break;
        case 'setx':
            moveTo(num(stmt.value), turtle.y);
            break;
        case 'sety':
            moveTo(turtle.x, num(stmt.value));
            break;
        case 'changex':
            moveTo(turtle.x + num(stmt.value), turtle.y);
            break;
        case 'changey':
            moveTo(turtle.x, turtle.y + num(stmt.value));
            break;
        case 'pendown':
            turtle.penDown = true;
            emit({ type: 'penstate' });
            break;
        case 'penup':
            turtle.penDown = false;
            emit({ type: 'penstate' });
            break;
        case 'pencolor':
            turtle.penColor = normalizeHex(stmt.value.value);
            emit({ type: 'penstate' });
            break;
        case 'pensize':
            turtle.penSize = Math.max(1, num(stmt.value));
            emit({ type: 'penstate' });
            break;
        case 'clear':
            emit({ type: 'clear' });
            break;
        case 'stamp':
            emit({ type: 'stamp' });
            break;
        case 'show':
            turtle.visible = stmt.visible;
            emit({ type: 'penstate' });
            break;
        case 'say':
            turtle.say = String(evalExpr(stmt.value));
            emit({ type: 'say', text: turtle.say });
            break;
        case 'wait':
            emit({ type: 'wait', seconds: Math.max(0, num(stmt.seconds)) });
            break;
        case 'set':
            vars[stmt.name.toLowerCase()] = evalExpr(stmt.value);
            break;
        case 'change':
            vars[stmt.name.toLowerCase()] = toNum(vars[stmt.name.toLowerCase()]) + num(stmt.value);
            break;
        case 'repeat': {
            const count = Math.floor(num(stmt.count));
            for (let n = 0; n < count; n++) {
                execBlock(stmt.body);
            }
            break;
        }
        case 'if':
            if (num(stmt.cond)) {
                execBlock(stmt.body);
            } else if (stmt.elseBody) {
                execBlock(stmt.elseBody);
            }
            break;
        default:
            break;
        }
    };

    execBlock(ast.body);

    return { ops, stage: { width: STAGE_WIDTH, height: STAGE_HEIGHT } };
}

function toNum(value) {
    const n = typeof value === 'number' ? value : parseFloat(value);
    return Number.isFinite(n) ? n : 0;
}

export { run, PenScriptError, STAGE_WIDTH, STAGE_HEIGHT, NAMED_COLORS };
