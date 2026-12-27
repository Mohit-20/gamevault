import fs from "fs";
import path from "path";

const outDir = path.join(process.cwd(), "public", "covers");
fs.mkdirSync(outDir, { recursive: true });

const covers = [
  {
    file: "golden-ring.svg",
    title: "ELDEN RING",
    subtitle: "SHADOW OF THE ERDTREE",
    bg1: "#14110B",
    bg2: "#3B2F16",
    accent: "#E3B34C",
    glow: "#F5D076",
    motif: "rings",
  },
  {
    file: "stellar-bot.svg",
    title: "ASTRO BOT",
    subtitle: "PLAYSTATION STUDIOS",
    bg1: "#0B2C78",
    bg2: "#1F6AE5",
    accent: "#7CD6FF",
    glow: "#FFFFFF",
    motif: "orbit",
  },
  {
    file: "nordic-frost.svg",
    title: "GOD OF WAR",
    subtitle: "RAGNARÖK",
    bg1: "#122130",
    bg2: "#355570",
    accent: "#D9E8F5",
    glow: "#6BA3D6",
    motif: "peaks",
  },
  {
    file: "emerald-horizon.svg",
    title: "FORZA HORIZON 5",
    subtitle: "MEXICO EDITION",
    bg1: "#2A1228",
    bg2: "#C84B31",
    accent: "#F7A440",
    glow: "#FFE194",
    motif: "sunroad",
  },
  {
    file: "starfield-void.svg",
    title: "STARFIELD",
    subtitle: "CONSTELLATION",
    bg1: "#0B111E",
    bg2: "#1E2D45",
    accent: "#E6A95C",
    glow: "#9FC5F8",
    motif: "eclipse",
  },
  {
    file: "halo-ring.svg",
    title: "HALO INFINITE",
    subtitle: "ZETA RING",
    bg1: "#0C211C",
    bg2: "#1F5744",
    accent: "#86D9A5",
    glow: "#D2F5DF",
    motif: "halo",
  },
  {
    file: "baldurs-gate.svg",
    title: "BALDUR'S GATE 3",
    subtitle: "LARIAN STUDIOS",
    bg1: "#1F0F12",
    bg2: "#542228",
    accent: "#E2B571",
    glow: "#F2D194",
    motif: "arch",
  },
  {
    file: "cyber-city.svg",
    title: "CYBERPUNK 2077",
    subtitle: "PHANTOM LIBERTY",
    bg1: "#16150E",
    bg2: "#3A3112",
    accent: "#F4D03F",
    glow: "#FF6B5A",
    motif: "skyline",
  },
  {
    file: "crimson-ronin.svg",
    title: "GHOST OF YŌTEI",
    subtitle: "NORTHERN FRONTIER",
    bg1: "#1C1414",
    bg2: "#4C2323",
    accent: "#E66A5C",
    glow: "#F5D0C5",
    motif: "moon",
  },
  {
    file: "iron-bastion.svg",
    title: "DOOM",
    subtitle: "THE DARK AGES",
    bg1: "#141010",
    bg2: "#3D1B14",
    accent: "#E05A2B",
    glow: "#F29D52",
    motif: "shield",
  },
  {
    file: "ember-citadel.svg",
    title: "SILKSONG",
    subtitle: "PHARLOOM",
    bg1: "#1A1216",
    bg2: "#4A1E2B",
    accent: "#F08A9B",
    glow: "#FFE0E5",
    motif: "spire",
  },
  {
    file: "tidal-horizon.svg",
    title: "DEATH STRANDING 2",
    subtitle: "ON THE BEACH",
    bg1: "#0F1D24",
    bg2: "#2C4B57",
    accent: "#9AD0DA",
    glow: "#E6F4F7",
    motif: "waves",
  },
  {
    file: "verdant-crown.svg",
    title: "FABLE",
    subtitle: "ALBION",
    bg1: "#122419",
    bg2: "#2E5A36",
    accent: "#C9DF8A",
    glow: "#F4F7D7",
    motif: "arch",
  },
  {
    file: "alan-noir.svg",
    title: "ALAN WAKE II",
    subtitle: "BRIGHT FALLS",
    bg1: "#111417",
    bg2: "#2C353D",
    accent: "#E07A5F",
    glow: "#F2EFE9",
    motif: "eclipse",
  },
  {
    file: "metaphor-royal.svg",
    title: "METAPHOR",
    subtitle: "REFANTAZIO",
    bg1: "#191528",
    bg2: "#3C3066",
    accent: "#E8C56E",
    glow: "#C7BDF2",
    motif: "rings",
  },
  {
    file: "hellblade-mist.svg",
    title: "HELLBLADE II",
    subtitle: "SENUA'S SAGA",
    bg1: "#15171A",
    bg2: "#394047",
    accent: "#B8C7D4",
    glow: "#EEF2F5",
    motif: "peaks",
  },
];

function renderMotif(motif, accent, glow) {
  switch (motif) {
    case "rings":
      return `
        <circle cx="300" cy="340" r="145" fill="none" stroke="${accent}" stroke-width="6" opacity="0.85"/>
        <circle cx="300" cy="275" r="95" fill="none" stroke="${glow}" stroke-width="4" opacity="0.7"/>
        <circle cx="235" cy="385" r="85" fill="none" stroke="${accent}" stroke-width="3.5" opacity="0.55"/>
        <circle cx="365" cy="385" r="85" fill="none" stroke="${accent}" stroke-width="3.5" opacity="0.55"/>
        <line x1="300" y1="120" x2="300" y2="540" stroke="${glow}" stroke-width="4" opacity="0.75"/>
      `;
    case "orbit":
      return `
        <circle cx="300" cy="340" r="130" fill="${accent}" opacity="0.22"/>
        <ellipse cx="300" cy="340" rx="220" ry="62" transform="rotate(-18 300 340)" fill="none" stroke="${glow}" stroke-width="4" opacity="0.7"/>
        <ellipse cx="300" cy="340" rx="190" ry="48" transform="rotate(24 300 340)" fill="none" stroke="${accent}" stroke-width="3" opacity="0.8"/>
        <circle cx="300" cy="340" r="68" fill="${glow}" opacity="0.92"/>
        <circle cx="276" cy="330" r="11" fill="#0B2C78"/>
        <circle cx="324" cy="330" r="11" fill="#0B2C78"/>
        <circle cx="465" cy="260" r="12" fill="${glow}"/>
        <circle cx="155" cy="220" r="6" fill="${accent}"/>
      `;
    case "peaks":
      return `
        <polygon points="0,560 150,310 300,560" fill="#000" opacity="0.35"/>
        <polygon points="150,560 330,235 520,560" fill="#000" opacity="0.5"/>
        <polygon points="340,560 510,330 620,560" fill="#000" opacity="0.35"/>
        <polygon points="330,235 385,330 330,305 280,335" fill="${glow}" opacity="0.65"/>
        <circle cx="300" cy="210" r="76" fill="${accent}" opacity="0.22"/>
        <line x1="120" y1="540" x2="480" y2="540" stroke="${accent}" stroke-width="2" opacity="0.3"/>
      `;
    case "sunroad":
      return `
        <circle cx="300" cy="310" r="150" fill="${glow}" opacity="0.9"/>
        <rect x="0" y="395" width="600" height="405" fill="#1C0E1D" opacity="0.92"/>
        <rect x="0" y="395" width="600" height="10" fill="${accent}" opacity="0.7"/>
        <polygon points="270,395 330,395 520,800 80,800" fill="#0D0812" opacity="0.75"/>
        <line x1="300" y1="405" x2="300" y2="800" stroke="${accent}" stroke-width="5" stroke-dasharray="28 24" opacity="0.8"/>
      `;
    case "eclipse":
      return `
        <circle cx="300" cy="325" r="152" fill="${glow}" opacity="0.3"/>
        <circle cx="300" cy="325" r="120" fill="${accent}" opacity="0.85"/>
        <circle cx="322" cy="310" r="112" fill="#0B111E"/>
        <path d="M90 480 Q300 410 510 480" fill="none" stroke="${glow}" stroke-width="2.5" opacity="0.45"/>
        <circle cx="140" cy="180" r="3" fill="${glow}" opacity="0.8"/>
        <circle cx="460" cy="150" r="4" fill="${glow}" opacity="0.7"/>
        <circle cx="490" cy="280" r="2.5" fill="${glow}" opacity="0.6"/>
      `;
    case "halo":
      return `
        <ellipse cx="300" cy="350" rx="260" ry="90" transform="rotate(-32 300 350)" fill="none" stroke="${glow}" stroke-width="28" opacity="0.82"/>
        <ellipse cx="300" cy="350" rx="260" ry="90" transform="rotate(-32 300 350)" fill="none" stroke="#0C211C" stroke-width="10" opacity="0.6"/>
        <circle cx="300" cy="340" r="95" fill="${accent}" opacity="0.16"/>
        <polygon points="0,610 180,470 360,540 600,450 600,800 0,800" fill="#081410" opacity="0.88"/>
      `;
    case "arch":
      return `
        <path d="M165 560 L165 300 Q165 150 300 150 Q435 150 435 300 L435 560 Z" fill="none" stroke="${accent}" stroke-width="8" opacity="0.75"/>
        <path d="M205 560 L205 320 Q205 210 300 210 Q395 210 395 320 L395 560 Z" fill="${glow}" opacity="0.18"/>
        <polygon points="300,255 340,365 300,475 260,365" fill="${accent}" opacity="0.85"/>
        <circle cx="300" cy="365" r="20" fill="${glow}"/>
      `;
    case "skyline":
      return `
        <rect x="65" y="290" width="68" height="270" fill="#000" opacity="0.55"/>
        <rect x="145" y="200" width="84" height="360" fill="#000" opacity="0.7"/>
        <rect x="242" y="140" width="102" height="420" fill="#000" opacity="0.82"/>
        <rect x="358" y="230" width="86" height="330" fill="#000" opacity="0.65"/>
        <rect x="456" y="310" width="78" height="250" fill="#000" opacity="0.5"/>
        <line x1="260" y1="180" x2="260" y2="520" stroke="${accent}" stroke-width="4" opacity="0.85"/>
        <line x1="378" y1="260" x2="378" y2="520" stroke="${glow}" stroke-width="4" opacity="0.75"/>
        <rect x="140" y="545" width="320" height="5" fill="${accent}" opacity="0.8"/>
      `;
    case "moon":
      return `
        <circle cx="300" cy="295" r="140" fill="${accent}" opacity="0.88"/>
        <path d="M0 545 Q170 430 350 510 T600 450 L600 800 L0 800 Z" fill="#120B0B" opacity="0.95"/>
        <circle cx="300" cy="295" r="175" fill="none" stroke="${glow}" stroke-width="2" opacity="0.3"/>
        <line x1="165" y1="530" x2="435" y2="475" stroke="${glow}" stroke-width="3" opacity="0.65"/>
      `;
    case "shield":
      return `
        <polygon points="300,150 455,220 420,440 300,535 180,440 145,220" fill="${accent}" opacity="0.18" stroke="${accent}" stroke-width="8"/>
        <polygon points="300,210 385,255 365,400 300,460 235,400 215,255" fill="none" stroke="${glow}" stroke-width="4" opacity="0.8"/>
        <line x1="300" y1="175" x2="300" y2="505" stroke="${accent}" stroke-width="6"/>
      `;
    case "spire":
      return `
        <polygon points="300,115 350,490 250,490" fill="${accent}" opacity="0.85"/>
        <circle cx="300" cy="275" r="135" fill="none" stroke="${glow}" stroke-width="3" opacity="0.4"/>
        <path d="M120 480 Q300 340 480 480" fill="none" stroke="${glow}" stroke-width="3" opacity="0.65"/>
      `;
    case "waves":
      return `
        <circle cx="300" cy="260" r="105" fill="${glow}" opacity="0.35"/>
        <path d="M0 400 Q150 350 300 400 T600 400 L600 800 L0 800 Z" fill="#172C36" opacity="0.85"/>
        <path d="M0 470 Q150 420 300 470 T600 470 L600 800 L0 800 Z" fill="#0F1D24" opacity="0.92"/>
        <path d="M0 540 Q150 500 300 540 T600 540 L600 800 L0 800 Z" fill="#0A1419"/>
      `;
    default:
      return "";
  }
}

for (const c of covers) {
  const id = c.file.replace(".svg", "");
  const fontSize = c.title.length > 15 ? 40 : c.title.length > 12 ? 46 : 52;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="600" height="800">
  <defs>
    <linearGradient id="bg-${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c.bg1}"/>
      <stop offset="100%" stop-color="${c.bg2}"/>
    </linearGradient>
    <radialGradient id="glow-${id}" cx="50%" cy="38%" r="55%">
      <stop offset="0%" stop-color="${c.glow}" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="${c.bg1}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="scrim-${id}" x1="0" y1="0.45" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.72"/>
    </linearGradient>
  </defs>
  <rect width="600" height="800" fill="url(#bg-${id})"/>
  <rect width="600" height="800" fill="url(#glow-${id})"/>
  ${renderMotif(c.motif, c.accent, c.glow)}
  <rect width="600" height="800" fill="url(#scrim-${id})"/>
  <rect x="28" y="28" width="544" height="744" rx="8" fill="none" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="1.5"/>
  <text x="48" y="688" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="2" fill="#FFFFFF">${c.title}</text>
  <text x="48" y="726" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="16" font-weight="600" letter-spacing="4" fill="${c.accent}">${c.subtitle}</text>
</svg>`;
  fs.writeFileSync(path.join(outDir, c.file), svg, "utf8");
}

console.log(`Generated ${covers.length} SVG covers in ${outDir}`);
