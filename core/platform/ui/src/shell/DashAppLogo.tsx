/** The dashapp.cloud logo (core/dashapp/website/public/logo.svg) as a component. */
const INK = 'M27 0h2v2h-2ZM30 0h2v2h-2ZM33 0h2v2h-2ZM24 3h2v2h-2ZM27 3h2v2h-2ZM30 3h2v2h-2ZM33 3h2v2h-2ZM36 3h2v2h-2ZM18 6h2v2h-2ZM21 6h2v2h-2ZM24 6h2v2h-2ZM27 6h2v2h-2ZM30 6h2v2h-2ZM33 6h2v2h-2ZM36 6h2v2h-2ZM39 6h2v2h-2ZM42 6h2v2h-2ZM15 9h2v2h-2ZM18 9h2v2h-2ZM21 9h2v2h-2ZM24 9h2v2h-2ZM27 9h2v2h-2ZM30 9h2v2h-2ZM33 9h2v2h-2ZM36 9h2v2h-2ZM39 9h2v2h-2ZM42 9h2v2h-2ZM12 12h2v2h-2ZM15 12h2v2h-2ZM18 12h2v2h-2ZM21 12h2v2h-2ZM24 12h2v2h-2ZM27 12h2v2h-2ZM30 12h2v2h-2ZM33 12h2v2h-2ZM36 12h2v2h-2ZM39 12h2v2h-2ZM42 12h2v2h-2ZM45 12h2v2h-2ZM12 15h2v2h-2ZM15 15h2v2h-2ZM18 15h2v2h-2ZM21 15h2v2h-2ZM24 15h2v2h-2ZM27 15h2v2h-2ZM30 15h2v2h-2ZM33 15h2v2h-2ZM36 15h2v2h-2ZM39 15h2v2h-2ZM42 15h2v2h-2ZM45 15h2v2h-2ZM15 18h2v2h-2ZM18 18h2v2h-2ZM21 18h2v2h-2ZM24 18h2v2h-2ZM27 18h2v2h-2ZM30 18h2v2h-2ZM33 18h2v2h-2ZM36 18h2v2h-2ZM39 18h2v2h-2ZM42 18h2v2h-2Z';
const ACCENT = 'M0 6h5v2h-5ZM0 12h8v2h-8ZM0 18h5v2h-5Z';

export function DashAppLogo({ height = 16 }: Readonly<{ height?: number }>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 48" height={height} width={(height * 340) / 48} role="img" aria-label="dashapp.cloud" style={{ display: 'block' }}>
      <g transform="translate(0 4) scale(2)" shapeRendering="crispEdges">
        <path style={{ fill: "var(--dash-logo-ink, #141218)" }} d={INK} />
        <path fill="#d10f49" d={ACCENT} />
      </g>
      <text x="110" y="35" fontFamily="Inter, 'Segoe UI', Arial, sans-serif" fontSize="30" fontWeight="700" letterSpacing="-1.2" style={{ fill: "var(--dash-logo-ink, #141218)" }}>
        dashapp<tspan fill="#d10f49">.</tspan><tspan fontWeight="500" style={{ fill: "var(--dash-logo-muted, #5d5866)" }}>cloud</tspan>
      </text>
    </svg>
  );
}
