import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Link } from "react-router";
import { HUB_NAME, HUB_URL, SPORTS, THIS_SPORT } from "../sports";

function Entry({ name, detail }: { name: string; detail: string }): ReactNode {
  return (
    <>
      <span className="sport-menu-name">{name}</span>
      <span className="sport-menu-detail">{detail}</span>
    </>
  );
}

/**
 * The sport menu in the top bar, the same as on the hub page: the hub (Home), then each sport's
 * forecaster. The button shows this sport; its own entry in the list is ticked.
 */
export function SportMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const focusFirst = useRef(false);
  const here = SPORTS.find((s) => s.key === THIS_SPORT);

  // a click or tap anywhere else closes it
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  // opened with the arrow key: move into the list
  useEffect(() => {
    if (open && focusFirst.current) root.current?.querySelector<HTMLElement>("ul a")?.focus();
    focusFirst.current = false;
  }, [open]);

  const links = () => [...(root.current?.querySelectorAll<HTMLElement>("ul a") ?? [])];

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape" && open) {
      setOpen(false);
      button.current?.focus();
    } else if (e.key === "ArrowDown" && !open && e.target === button.current) {
      e.preventDefault();
      focusFirst.current = true;
      setOpen(true);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && open) {
      e.preventDefault();
      const all = links();
      const i = all.indexOf(document.activeElement as HTMLElement);
      if (e.key === "ArrowDown") all[(i + 1) % all.length]?.focus();
      else all[(i <= 0 ? all.length : i) - 1]?.focus();
    }
  }

  return (
    <nav
      className="sport-menu"
      aria-label="Sports"
      ref={root}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className="sport-menu-button"
        aria-expanded={open}
        aria-controls="sport-menu-list"
        onClick={() => setOpen(!open)}
      >
        {here?.label ?? "Sports"}
        <span className="chev" aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul className="sport-menu-list" id="sport-menu-list">
          <li>
            <a href={HUB_URL}><Entry name="Home" detail={HUB_NAME} /></a>
          </li>
          <li className="sport-menu-group" role="presentation">Sports</li>
          {SPORTS.map((s) => (
            <li key={s.key}>
              {s.key === THIS_SPORT ? (
                <Link to="/" className="active" aria-current="page" onClick={() => setOpen(false)}>
                  <Entry name={s.label} detail={s.name} />
                </Link>
              ) : (
                <a href={s.url}><Entry name={s.label} detail={s.name} /></a>
              )}
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
