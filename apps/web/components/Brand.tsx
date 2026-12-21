export function Brand({
  href,
  onClick,
}: {
  href: string;
  onClick?: () => void;
}) {
  return (
    <a
      className="gap-[7px] font-display text-[27px] font-extrabold tracking-[-1.4px] max-[641px]:gap-[3px] max-[641px]:text-[20px] max-[641px]:[&_svg]:w-[27px]"
      href={href}
      onClick={onClick}
    >
      {" "}
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <path fill="#ab81ff" d="M2 4l9 3v26l-9-4zM14 7l9-4v11l-9 9z" />
        <path fill="#8650fc" d="M14 26L34 5h-8L14 17zm2-1 6-6 12 12H23z" />
      </svg>
      Kornhwa
    </a>
  );
}
