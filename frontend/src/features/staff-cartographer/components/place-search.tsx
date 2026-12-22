import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { t } from '@/locales/en';
import { geocodeSearch } from '../api/cartographer-api';
import type { GeocodeResult } from '../types';

interface PlaceSearchProps {
  onSelect: (result: GeocodeResult) => void;
}

export function PlaceSearch({ onSelect }: PlaceSearchProps) {
  const inputId = useId();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showResults, setShowResults] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setShowResults(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed) return;

    setIsSearching(true);
    setError(null);
    setResults([]);
    try {
      const data = await geocodeSearch(trimmed);
      setResults(data);
      setShowResults(true);
      if (data.length === 0) setError(t('staff.cartographer.placeSearch.empty'));
    } catch {
      setError(t('staff.cartographer.placeSearch.error'));
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelect = (result: GeocodeResult) => {
    onSelect(result);
    setShowResults(false);
    setQuery('');
    setResults([]);
  };

  return (
    <div ref={containerRef} className="relative space-y-1">
      <label htmlFor={inputId} className="text-sm font-semibold text-navy">
        {t('staff.cartographer.placeSearch.label')}
      </label>
      <div className="flex flex-wrap gap-2">
        <div className="min-w-0 flex-1">
          <Input
            id={inputId}
            type="text"
            value={query}
            placeholder={t('staff.cartographer.placeSearch.placeholder')}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleSearch();
              }
            }}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          loading={isSearching}
          disabled={!query.trim()}
          onClick={() => void handleSearch()}
        >
          {t('staff.cartographer.placeSearch.button')}
        </Button>
      </div>

      {error && <p className="text-sm text-starText">{error}</p>}

      {showResults && results.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-flag bg-card shadow-lg">
          {results.map((result, index) => (
            <li key={`${result.formatted_address}-${index}`} className="border-b border-flag/40 last:border-b-0">
              <button
                type="button"
                className="w-full px-3 py-2 text-left hover:bg-page focus:bg-page focus:outline-none"
                onClick={() => handleSelect(result)}
              >
                <p className="text-sm font-medium text-navy">{result.formatted_address}</p>
                {result.lat != null && result.lng != null && (
                  <p className="text-xs text-navy/70">
                    {result.lat.toFixed(6)}, {result.lng.toFixed(6)}
                  </p>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
