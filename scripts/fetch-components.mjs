import { writeFile } from 'node:fs/promises';
for (const name of ['button','badge','input','table','select','tabs','tooltip','progress']) {
  const response = await fetch(`https://ui.shadcn.com/r/styles/new-york/${name}.json`);
  if (!response.ok) throw Error(`${name}: ${response.status}`);
  const registry = await response.json();
  for (const file of registry.files) {
    await writeFile(`web/components/ui/${file.path.split('/').pop()}`,file.content);
  }
  console.log(`Added shadcn ${name}`);
}
