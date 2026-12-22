module.exports = {
  darkMode: ['class'], content: ['./web/**/*.{ts,tsx}'],
  theme: { extend: {
    colors: Object.fromEntries(['background','foreground','border','input','ring','primary','secondary','muted','accent','destructive','popover'].map(name=>[name, ['primary','secondary','muted','accent','destructive','popover'].includes(name) ? {DEFAULT:`hsl(var(--${name}))`,foreground:`hsl(var(--${name}-foreground))`} : `hsl(var(--${name}))`])),
    borderRadius: {lg:'var(--radius)',md:'calc(var(--radius) - 2px)',sm:'calc(var(--radius) - 4px)'},
  } }, plugins: [require('tailwindcss-animate')],
};
