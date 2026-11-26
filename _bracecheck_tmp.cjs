const fs = require('fs');
const file = process.argv[2];
const src = fs.readFileSync(file, 'utf8');
let i = 0, n = src.length, line = 1;
const stack = [];
let inLine = false, inBlock = false;
const top = () => stack[stack.length - 1];
while (i < n) {
  const c = src[i], next = src[i + 1];
  if (c === '\n') { line++; i++; inLine = false; continue; }
  if (inLine) { i++; continue; }
  if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i += 2; continue; } i++; continue; }
  const t = top();
  if (t && t.type === 'template') {
    if (c === '`') { stack.pop(); i++; continue; }
    if (c === '$' && next === '{') { stack.push({ type: 'expr', line }); i += 2; continue; }
    i++; continue;
  }
  if (c === '/' && next === '/') { inLine = true; i += 2; continue; }
  if (c === '/' && next === '*') { inBlock = true; i += 2; continue; }
  if (c === '"' || c === "'") {
    const q = c; i++;
    while (i < n) {
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === q) { i++; break; }
      if (src[i] === '\n') line++;
      i++;
    }
    continue;
  }
  if (c === '`') { stack.push({ type: 'template', line }); i++; continue; }
  if (c === '{') { stack.push({ type: 'brace', line }); i++; continue; }
  if (c === '}') {
    const tt = top();
    if (tt && (tt.type === 'brace' || tt.type === 'expr')) { stack.pop(); i++; continue; }
    console.log('EXTRA } at line', line);
    i++; continue;
  }
  if (c === '(') { stack.push({ type: 'paren', line }); i++; continue; }
  if (c === ')') { const tt = top(); if (tt && tt.type === 'paren') stack.pop(); i++; continue; }
  if (c === '[') { stack.push({ type: 'bracket', line }); i++; continue; }
  if (c === ']') { const tt = top(); if (tt && tt.type === 'bracket') stack.pop(); i++; continue; }
  i++;
}
console.log('FINAL_STACK_DEPTH', stack.length, 'for', file);
for (const f of stack) console.log('  unclosed', f.type, 'opened at line', f.line);
