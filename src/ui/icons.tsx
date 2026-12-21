import type { ReactNode } from 'react';

/** One inline icon: a 24 px box drawn with the app's own 1.75 px round stroke, never filled. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const ScissorsIcon = () => (
  <Icon>
    <circle cx="6" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <path d="M8.6 7.6 20 18.5M8.6 16.4 20 5.5" />
  </Icon>
);

export const StampIcon = () => (
  <Icon>
    <path d="M12 20.5 4.5 13a4.6 4.6 0 0 1 6.5-6.5l1 1 1-1a4.6 4.6 0 0 1 6.5 6.5z" />
  </Icon>
);

export const PatternIcon = () => (
  <Icon>
    <path d="M12 3.5 19.4 7.75v8.5L12 20.5 4.6 16.25v-8.5z" />
    <circle cx="12" cy="12" r="2.2" />
  </Icon>
);

export const SurpriseIcon = () => (
  <Icon>
    <path d="M12 3c.8 5.2 3.8 8.2 9 9-5.2.8-8.2 3.8-9 9-.8-5.2-3.8-8.2-9-9 5.2-.8 8.2-3.8 9-9z" />
  </Icon>
);

export const UndoIcon = () => (
  <Icon>
    <path d="M8.5 6.5 4 11l4.5 4.5M4 11h9a5 5 0 0 1 0 10H9" />
  </Icon>
);

export const RedoIcon = () => (
  <Icon>
    <path d="M15.5 6.5 20 11l-4.5 4.5M20 11h-9a5 5 0 0 0 0 10h4" />
  </Icon>
);

export const MenuIcon = () => (
  <Icon>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
);

export const SoundOnIcon = () => (
  <Icon>
    <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
  </Icon>
);

export const SoundOffIcon = () => (
  <Icon>
    <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4zM16 9.5l5 5M21 9.5l-5 5" />
  </Icon>
);

export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);

export const ConfirmIcon = () => (
  <Icon>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);
