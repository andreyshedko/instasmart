import { useId } from "react";

export default function Planet() {
  const id = useId();
  return (
    <svg className="planet" viewBox="0 0 480 300" role="img" aria-label="Венера в полосах облаков на фоне звёзд">
      <defs>
        <radialGradient id={id + "-sun"} cx=".28" cy=".2" r=".92">
          <stop stopColor="#fff0b6" />
          <stop offset=".48" stopColor="#ffc17e" />
          <stop offset=".76" stopColor="#c36b48" />
          <stop offset="1" stopColor="#502c3e" />
        </radialGradient>
        <clipPath id={id + "-disc"}><circle cx="226" cy="148" r="117" /></clipPath>
      </defs>
      <g fill="#ffeac4">
        {[[35,80],[76,201],[105,32],[174,17],[294,287],[366,58],[399,117],[437,240],[62,262]].map(([x,y]) =>
          <circle key={x} cx={x} cy={y} r={x % 3 === 0 ? 1.8 : 1} />
        )}
      </g>
      <ellipse cx="227" cy="151" rx="211" ry="76" transform="rotate(-27 227 151)" fill="none" stroke="#f6c493" opacity=".55" />
      <circle cx="226" cy="148" r="117" fill={'url(#' + id + '-sun)'} />
      <g clipPath={'url(#' + id + '-disc)'} fill="none" strokeLinecap="round">
        {[-75,-40,0,23,48,70,95,137,156,182,210].map((y,i) =>
          <path key={y} transform={'translate(0 ' + y + ')'} d="M75 5 C150 89 222 1 270 59 S362 119 387 74"
            stroke={i % 3 ? '#ffdda0' : '#9a523a'} strokeWidth={i % 3 ? 5 : 12} opacity=".37" />
        )}
      </g>
      <circle cx="397" cy="45" r="4" fill="#ffdfa8"/>
    </svg>
  );
}
