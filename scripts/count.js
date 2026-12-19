process.env.DATA_FILE = process.env.DATA_FILE || '/tmp/spider-count.json';
await import('../commands/index.js');
const { summary, CATS } = await import('../lib/core.js');
const s = summary();
console.log(`\n🕷️ ${s.total} commandes · ${s.premium} premium\n`);
for (const [k, v] of Object.entries(CATS)) console.log(`${v[0]} ${v[1].padEnd(22)} ${s.byCat[k] || 0}`);
