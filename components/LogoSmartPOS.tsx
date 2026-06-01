import Image from 'next/image';

export function LogoSmartPOS({
  className = '',
  height = 42,
  priority = false,
}: {
  className?: string;
  height?: number;
  priority?: boolean;
}) {
  const ratio = 741 / 633;
  const width = Math.round(height * ratio);

  return (
    <span className={`inline-flex items-center ${className}`} aria-label="SmartPOS">
      <Image
        src="/brand/logo-clean.png"
        alt="SmartPOS"
        width={width}
        height={height}
        priority={priority}
        className="select-none object-contain"
        style={{ width: 'auto', height }}
        draggable={false}
      />
    </span>
  );
}
