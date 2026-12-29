import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  ArrowUpRight,
  Clock,
  Bookmark,
  Heart,
  Send,
  Coins,
  Coffee,
  Disc3,
  BookOpen,
  EllipsisVertical,
} from "lucide-react";
import { cards } from "./catalog";
import Planet from "./Planet";
import { CategoryMark } from "./CategoryMark";
import { useStore } from "./store";

type Card = (typeof cards)[number];
const labels: Record<string, string> = {
  fact: "Интересный факт",
  science: "Научное объяснение",
  thought: "Мысленный эксперимент",
  book: "Идея из книги",
  quiz: "Вопрос читателю",
  history: "История",
  effect: "Психологический эффект",
  quote: "Цитата",
  myth: "Миф или правда",
  comparison: "Сравнение величин",
  tip: "Практический совет",
  paradox: "Парадокс",
  connection: "Необычная связь",
};

function Illustration({ card }: { card: Card }) {
  if (card.legend)
    return (
      <div className={"legend-art legend-" + card.type}>{card.legend}</div>
    );
  switch (card.type) {
    case "fact":
      return <Planet />;
    case "science":
      return (
        <svg className="marine-art" viewBox="0 0 360 220" role="img" aria-label="Осьминог с восемью изогнутыми щупальцами">
          <g fill="none" stroke="#f18f77" strokeWidth="9" strokeLinecap="round">
            {["M155 118 Q125 110 107 142 T58 129","M158 125 Q133 128 123 161 T80 166",
              "M166 127 Q143 148 147 173 T118 194","M171 129 Q157 153 170 180 T149 207",
              "M182 129 Q201 148 188 177 T212 201","M189 125 Q219 144 217 169 T247 179",
              "M194 119 Q230 119 246 148 T287 147","M194 113 Q224 98 252 119 T302 106"].map(d => <path key={d} d={d} />)}
          </g>
          <path fill="#ffb28b" d="M142 107 C132 79 135 37 168 30 C206 20 223 59 208 97 Q204 110 198 127 Q179 143 154 126 Z"/>
          <path fill="none" stroke="#ffdac0" strokeWidth="4" strokeLinecap="round" d="M148 77 Q145 52 166 43"/>
          <g fill="#382a38"><circle cx="158" cy="107" r="4"/><circle cx="190" cy="104" r="4"/></g>
        </svg>
      );
    case "thought":
      return (
        <svg className="ship-art" viewBox="0 0 360 220" role="img" aria-label="Деревянный корабль Тесея под парусом">
          <circle cx="235" cy="68" r="36" fill="#e1cf89" opacity=".8"/>
          <path fill="none" stroke="#e5d7a1" strokeWidth="4" d="M168 151 V34"/>
          <path fill="#fbdfa7" d="M159 45 Q153 91 103 130 L159 124 Z"/>
          <path fill="#d1966f" d="M176 39 Q225 65 235 123 Q209 112 176 129 Z"/>
          <path fill="#dfb17a" d="M75 143 Q163 158 267 135 L237 163 Q211 179 110 171 Z"/>
          <g fill="none" stroke="#9abda8" strokeWidth="2"><path d="M46 183 Q83 173 120 183 T194 183 T268 183 T324 183"/><path d="M81 197 Q116 190 151 197 T222 197 T280 197"/></g>
        </svg>
      );
    case "effect":
      return (
        <div className="print-art">
          <Coffee />
          <span>Эффект владения</span>
        </div>
      );
    case "history":
      return (
        <div className="print-art">
          <Disc3 />
          <span>«Вояджер», 1977</span>
        </div>
      );
    case "book":
      return (
        <div className="print-art book-art">
          <BookOpen />
          <span>
            Богатство народов
            <br />
            <small>Адам Смит</small>
          </span>
        </div>
      );
    case "quote":
      return (
        <blockquote lang="en" className="quote-art">
          “Curiouser
          <br />
          and curiouser!”
        </blockquote>
      );
    default:
      return <Coins className="coin-art" aria-hidden="true" />;
  }
}

function Publication({
  card,
  openDetails,
  openShare,
  hide,
}: {
  card: Card;
  openDetails: () => void;
  openShare: () => void;
  hide: () => void;
}) {
  const [answer, setAnswer] = useState<number>();
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [burst, setBurst] = useState(false);
  const lastTap = useRef(0);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const act = useStore((s) => s.act);
  const liked = useStore((s) => s.liked.includes(card.id));
  const saved = useStore((s) => s.saved.includes(card.id));
  useEffect(() => {
    if (!burst) return;
    const timer = setTimeout(() => setBurst(false), 650);
    return () => clearTimeout(timer);
  }, [burst]);
  useEffect(() => {
    if (!menuOpen) return;
    const items = () =>
      Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    items()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const list = items();
      if (!list.length) return;
      const index = list.indexOf(document.activeElement as HTMLButtonElement);
      let next = index;
      if (event.key === "ArrowDown") next = (index + 1 + list.length) % list.length;
      if (event.key === "ArrowUp") next = (index - 1 + list.length) % list.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = list.length - 1;
      event.preventDefault();
      list[next]?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!(event.target as HTMLElement).closest(".card-menu,.publication-tools"))
        setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [menuOpen]);
  function like() {
    if (!useStore.getState().liked.includes(card.id))
      act("card_liked", card.id);
    setBurst(true);
  }
  function doubleTap(event: React.TouchEvent) {
    if ((event.target as HTMLElement).closest("button,a")) return;
    const now = Date.now();
    if (now - lastTap.current < 320) {
      like();
      lastTap.current = 0;
    } else lastTap.current = now;
  }
  const source = card.sources[0];
  return (
    <article
      className={"card " + card.color + (burst ? " double-liked" : "")}
      onDoubleClick={like}
      onTouchEnd={doubleTap}
    >
      {burst && <Heart className="heart-burst" aria-hidden="true" fill="currentColor" />}
      <div className={"publication-cover" + (card.image?.url ? " has-image" : "")}>
      <div className="card-meta">
        <span>
          <CategoryMark category={card.category} />
          {card.category}
        </span>
        <span>
          <Clock size={12} />
          {card.estimatedReadingSeconds} сек
        </span>
      </div>
      <div className={"cover-art" + (card.image?.url ? " has-image" : "")}>
        {card.image?.url ? (
          <img
            className={
              "card-image" +
              (card.image.kind === "original" ||
              card.image.kind === "ai" ||
              /^data:image\/(svg\+xml|png|webp)|\\.(svg|png|webp)(?:[?#]|$)/i.test(card.image.url)
                ? " contain"
                : "")
            }
            src={card.image.url}
            alt={card.image.alt}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <Illustration card={card} />
        )}
      </div>
      <div className="publication-tools" onDoubleClick={e => e.stopPropagation()}>
        <button aria-label="Нравится" title="Нравится" aria-pressed={liked} onClick={() => act("card_liked", card.id)}>
          <Heart fill={liked ? "currentColor" : "none"} />
        </button>
        <button aria-label={saved ? "Сохранено" : "Сохранить"} title={saved ? "Сохранено" : "Сохранить"} aria-pressed={saved} onClick={() => act("card_saved", card.id)}>
          <Bookmark fill={saved ? "currentColor" : "none"} />
        </button>
        <button aria-label="Поделиться" title="Поделиться" onClick={openShare}><Send /></button>
        <button
          ref={menuButtonRef}
          aria-label="Ещё действия"
          title="Ещё действия"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <EllipsisVertical />
        </button>
      </div>
      {menuOpen && (
        <div
          ref={menuRef}
          className="card-menu"
          role="menu"
          aria-label="Дополнительные действия"
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <button role="menuitem" onClick={() => { setMenuOpen(false); openDetails(); }}>
            Чуть глубже
          </button>
          <button role="menuitem" onClick={() => { setMenuOpen(false); openShare(); }}>
            Поделиться
          </button>
          <button role="menuitem" onClick={() => { setMenuOpen(false); hide(); }}>
            Не интересно
          </button>
        </div>
      )}
      </div>
      <div className="card-copy">
        <span className="eyebrow">{labels[card.type]}</span>
        <h1>{card.title}</h1>
        {card.author && (
          <span className="card-byline">
            {card.author}
            {card.bookTitle ? ` · «${card.bookTitle}»` : ""}
          </span>
        )}
        <p>{card.content}</p>
        {card.type === "thought" && (
          <>
            <button
              className="reveal"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {" "}
              {expanded ? "Скрыть объяснение" : "Открыть объяснение"}{" "}
            </button>
            {expanded && <p>{card.extendedContent}</p>}
          </>
        )}
        {card.quiz && (
          <>
            <div className="quiz-options">
              {card.quiz.options.map((option, i) => (
                <button
                  key={option}
                  disabled={answer !== undefined}
                  onClick={() => {
                    setAnswer(i);
                    act("quiz_answered", card.id);
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
            {answer !== undefined && (
              <div role="status">
                <strong>
                  {answer === card.quiz.correctAnswerIndex
                    ? "Верно!"
                    : "Правильный ответ — " + card.quiz.options[card.quiz.correctAnswerIndex] + "."}
                </strong>
                <p>{card.quiz.explanation}</p>
              </div>
            )}
          </>
        )}
        <button className="read-more" onClick={openDetails}>
          Чуть глубже <ArrowUpRight size={17} />
        </button>
      </div>
      <div className="card-footer">{source?.title}</div>
    </article>
  );
}

export interface DeckNavigation {
  turn(direction: 1 | -1): void;
}

export function ReadingDeck({
  index, previous, following, move, openDetails, openShare, hide, navigation,
}: {
  index: number;
  previous: number;
  following: number;
  move: (direction: 1 | -1) => void;
  openDetails: () => void;
  openShare: () => void;
  hide: () => void;
  navigation: Ref<DeckNavigation>;
}) {
  const container = useRef<HTMLDivElement>(null);
  const moveRef = useRef(move);
  moveRef.current = move;
  const [position, setPosition] = useState(0);
  const landingOffset = useRef(0);
  const turning = useRef(false);

  function turn(direction: 1 | -1) {
    const list = container.current;
    if (!list || turning.current) return;
    const target = list.children[1 + direction] as HTMLElement;
    turning.current = true;
    list.dataset.scrolling = "true";
    list.scrollTo({
      top: target.offsetTop,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }
  useImperativeHandle(navigation, () => ({turn}), []);

  useLayoutEffect(() => {
    const list = container.current!;
    delete list.dataset.scrolling;
    const middle = list.children[1] as HTMLElement;
    // Keep the landed publication in exactly the same place while recycling the far panel.
    list.scrollTo({top: middle.offsetTop + landingOffset.current, behavior: "instant"});
    landingOffset.current = 0;
    turning.current = false;
    let committed = false;
    let timer: ReturnType<typeof setTimeout>;
    let touching = false;
    let waitingSince = 0;
    // A font or viewport resize can move the middle panel by a whole screen.
    // Keep its reading offset before treating any resulting scroll event as a turn.
    let middleTop = middle.offsetTop;
    let readingOffset = Math.max(0, list.scrollTop - middleTop);
    function maintainPosition() {
      if (middle.offsetTop === middleTop) return;
      middleTop = middle.offsetTop;
      const available = Math.max(0, middle.offsetHeight - list.clientHeight);
      list.scrollTo({top: middleTop + Math.min(readingOffset, available), behavior: "instant"});
    }
    const resize = new ResizeObserver(maintainPosition);
    resize.observe(list);
    for (const panel of list.children) resize.observe(panel);
    const settle = () => {
      if (committed || touching || !list.dataset.scrolling) return;
      maintainPosition();
      const [before, current, after] = Array.from(list.children) as HTMLElement[];
      const top = list.scrollTop;
      const direction = top >= after.offsetTop - 1 ? 1 :
        top + list.clientHeight <= current.offsetTop + 1 ? -1 : 0;
      if (!direction) {
        if (turning.current) {
          // A stale scrollend from the initial scrollTo can arrive mid-animation in Firefox.
          // Keep waiting for the programmatic turn to reach its target, but bail out eventually.
          if (!waitingSince) waitingSince = Date.now();
          if (Date.now() - waitingSince < 1500) {
            clearTimeout(timer);
            timer = setTimeout(settle, 150);
            return;
          }
        }
        waitingSince = 0;
        turning.current = false;
        delete list.dataset.scrolling;
        return;
      }
      waitingSince = 0;
      committed = true;
      const target = direction === 1 ? after : before;
      landingOffset.current = Math.max(0, top - target.offsetTop);
      setPosition(value => value + direction);
      moveRef.current(direction);
    };
    const onScroll = () => {
      maintainPosition();
      readingOffset = Math.max(0, list.scrollTop - middleTop);
      clearTimeout(timer);
      timer = setTimeout(settle, 120);
    };
    const enableSnap = () => { list.dataset.scrolling = "true"; };
    let touchStartY = 0;
    let touchStartX = 0;
    let touchActive = false;
    const onStart = (event: TouchEvent) => {
      touching = true;
      enableSnap();
      const touch = event.touches[0];
      if (touch) {
        touchStartY = touch.clientY;
        touchStartX = touch.clientX;
        touchActive = true;
      }
    };
    const onEnd = (event: TouchEvent) => {
      touching = false;
      if (touchActive) {
        touchActive = false;
        const touch = event.changedTouches[0];
        if (touch) {
          const dy = touchStartY - touch.clientY;
          const dx = Math.abs(touch.clientX - touchStartX);
          // Явно перелистываем по свайпу, не полагаясь только на нативный scroll-snap:
          // так свайп срабатывает одинаково в Safari, Chrome и WebView.
          if (Math.abs(dy) > Math.max(48, list.clientHeight * 0.16) && Math.abs(dy) > dx * 1.15) {
            turn(dy > 0 ? 1 : -1);
          }
        }
      }
      onScroll();
    };
    list.addEventListener("wheel", enableSnap, {passive:true});
    list.addEventListener("keydown", enableSnap);
    list.addEventListener("scrollend", settle);
    list.addEventListener("scroll", onScroll, {passive:true});
    list.addEventListener("touchstart", onStart, {passive:true});
    list.addEventListener("touchend", onEnd, {passive:true});
    list.addEventListener("touchcancel", onEnd, {passive:true});
    return () => {
      resize.disconnect();
      list.removeEventListener("wheel", enableSnap);
      list.removeEventListener("keydown", enableSnap);
      clearTimeout(timer);
      list.removeEventListener("scrollend", settle);
      list.removeEventListener("scroll", onScroll);
      list.removeEventListener("touchstart", onStart);
      list.removeEventListener("touchend", onEnd);
      list.removeEventListener("touchcancel", onEnd);
    };
  }, [index, position]);

  return (
    <div className="viewport" ref={container} aria-label="Лента карточек">
      {[previous,index,following].map((cardIndex,slot) => {
        const card = cards[cardIndex];
        return (
          <div className="snap-panel" key={position+slot} aria-hidden={slot !== 1}
            inert={slot !== 1} data-current={slot === 1}>
            <Publication key={card.id} card={card} openDetails={openDetails} openShare={openShare} hide={hide} />
          </div>
        );
      })}
    </div>
  );
}
