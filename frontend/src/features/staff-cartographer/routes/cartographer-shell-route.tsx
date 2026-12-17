import { Card } from '@/components/ui/card';
import { t } from '@/locales/en';

export function CartographerShellRoute() {
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold">{t('staff.cartographer.heading')}</h1>
      <Card>
        <p className="text-sm text-navy/80">{t('staff.cartographer.placeholder')}</p>
      </Card>
    </div>
  );
}

export default CartographerShellRoute;
