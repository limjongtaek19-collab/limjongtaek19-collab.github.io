import fs from 'node:fs/promises';
const html = await fs.readFile('src/index.html','utf8');
new Function(html.split('<script>')[1].split('</script>')[0]);
await fs.mkdir('dist/server',{recursive:true});
const worker = await fs.readFile('worker.mjs','utf8');
await fs.writeFile('dist/server/index.js',worker.replace("import html from './page.mjs';",'const html = '+JSON.stringify(html)+';'));
await fs.rm('dist/server/page.mjs',{force:true});
