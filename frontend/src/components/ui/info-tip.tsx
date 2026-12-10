import * as Popover from '@radix-ui/react-popover';
import { useRef, useState, type ReactNode } from 'react';

interface InfoTipProps {
  /** Accessible name for the trigger, e.g. "About the registration fee". */
  label: string;
  /**
   * Also open while a mouse hovers the icon, like a tooltip (without moving
   * focus). A click while hovering pins it open; tap and Enter/Space still
   * toggle it, and Escape or an outside click still close it.
   */
  openOnHover?: boolean;
  children: ReactNode;
}

export function InfoTip({ label, openOnHover = false, children }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  // True while a mouse is over the icon.
  const hovered = useRef(false);
  // True while the blurb is open only because of that hover: leaving closes it,
  // and focus stays where it was (a hover must not pull focus into the blurb or
  // back onto the icon). A click while hovering pins it open instead.
  const hoverOpened = useRef(false);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) hoverOpened.current = false;
        setOpen(next);
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          className="relative inline-flex h-6 w-6 before:absolute before:-inset-[10px] before:content-[''] items-center justify-center rounded-full text-base leading-none text-link focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
          onPointerEnter={(event) => {
            if (!openOnHover || event.pointerType !== 'mouse') return;
            hovered.current = true;
            if (open) return;
            hoverOpened.current = true;
            setOpen(true);
          }}
          onPointerLeave={(event) => {
            if (!openOnHover || event.pointerType !== 'mouse') return;
            hovered.current = false;
            if (hoverOpened.current) setOpen(false);
          }}
          onClick={(event) => {
            if (!hovered.current || !hoverOpened.current) return;
            // Pin it: skip Radix's toggle, which would shut the blurb the hover opened.
            hoverOpened.current = false;
            event.preventDefault();
          }}
        >
          <span aria-hidden="true">ⓘ</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          aria-label={label}
          sideOffset={6}
          collisionPadding={12}
          onOpenAutoFocus={(event) => {
            if (hoverOpened.current) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            if (hoverOpened.current) event.preventDefault();
          }}
          className="z-50 max-w-[min(20rem,calc(100vw-1.5rem))] rounded-md border border-flag bg-white p-3 font-sans text-sm text-navy shadow-md focus:outline-none"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
