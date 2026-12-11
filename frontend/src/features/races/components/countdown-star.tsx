import { ChicagoStar } from '@/components/ui/chicago-star';

interface CountdownStarProps {
  /** Already padded, e.g. "09". */
  value: string;
  /** Pulse once each time the value changes (the seconds star). The pulse stops under reduced motion. */
  pulse?: boolean;
}

/**
 * A red Chicago star with a number in its hub. The star's hub is small, so the digits are sized
 * from the star's own width: two digits fit at 30%, three-digit day counts drop to 22%.
 */
export function CountdownStar({ value, pulse = false }: CountdownStarProps) {
  const fontSize = value.length >= 3 ? '[font-size:22cqw]' : '[font-size:30cqw]';
  return (
    <div className="relative aspect-square [container-type:inline-size]">
      {/* Keyed on the value so the pulse restarts on every tick. */}
      <div key={pulse ? value : 'still'} className={`${pulse ? 'tick-pulse ' : ''}absolute inset-0`}>
        <ChicagoStar filled className="h-full w-full drop-shadow-[0_2px_0_rgba(18,32,47,0.2)]" />
        <span
          className={`absolute inset-0 grid place-items-center font-display font-bold leading-none tabular-nums text-white ${fontSize}`}
        >
          {value}
        </span>
      </div>
    </div>
  );
}
