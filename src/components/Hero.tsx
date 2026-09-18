/**
 * The landing illustration, cut from paper: skyline, sun, a subway-dash route,
 * a cab, and a girl mid-stride conquering the city. Every shape is a div, as
 * in the design — no images to load, and it recolors with the tokens.
 */
export function Hero({ stamp }: { stamp?: string }) {
  return (
    <div className="hero-illus" role="img" aria-label="A skyline, a yellow sun, a cab, and someone running through New York">
      <div className="hi-route" />
      <div className="hi-sun" />
      {stamp ? <div className="hi-stamp">{stamp}</div> : null}
      <div className="hi-sky" />
      <div className="hi-motion">
        <span />
        <span />
      </div>
      <div className="hi-girl">
        <div className="g-pony" />
        <div className="g-head" />
        <div className="g-arm" />
        <div className="g-torso" />
        <div className="g-legf">
          <div className="g-legb" />
        </div>
      </div>
      <div className="hi-cab" />
    </div>
  );
}

/** The shorter sun-and-skyline band used on the returning-guest screen. */
export function HeroCompact() {
  return (
    <div className="hero-illus" style={{ height: 96 }} aria-hidden="true">
      <div className="hi-sun" style={{ width: 26, height: 26 }} />
      <div className="hi-sky" style={{ height: 52 }} />
    </div>
  );
}
