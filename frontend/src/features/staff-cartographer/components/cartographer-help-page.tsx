import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ChicagoStar } from '@/components/ui/chicago-star';
import { t } from '@/locales/en';

interface CartographerHelpPageProps {
  /** Replays the Dashboard tour; the button is left out without it. */
  onTakeTour?: () => void;
}

export function CartographerHelpPage({ onTakeTour }: CartographerHelpPageProps = {}) {
  const steps = [
    {
      title: t('staff.cartographer.help.step1.title'),
      body: t('staff.cartographer.help.step1.body'),
      linkTo: '/staff/cartographer/locations',
      linkLabel: t('staff.cartographer.help.step1.link'),
    },
    {
      title: t('staff.cartographer.help.step2.title'),
      body: t('staff.cartographer.help.step2.body'),
      linkTo: '/staff/cartographer/plans',
      linkLabel: t('staff.cartographer.help.step2.link'),
    },
    {
      title: t('staff.cartographer.help.step3.title'),
      body: t('staff.cartographer.help.step3.body'),
    },
    {
      title: t('staff.cartographer.help.step4.title'),
      body: t('staff.cartographer.help.step4.body'),
    },
  ];

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="font-display text-xl font-semibold text-navy">
            {t('staff.cartographer.help.heading')}
          </h2>
          <p className="text-sm text-navy/80">{t('staff.cartographer.help.intro')}</p>
        </div>
        {onTakeTour && (
          <Button variant="secondary" className="gap-1.5" onClick={onTakeTour}>
            <ChicagoStar filled className="h-4 w-4" />
            {t('staff.cartographer.help.tour')}
          </Button>
        )}
      </div>

      <ol className="space-y-4">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-3">
            <StepNumber number={index + 1} />
            <div className="min-w-0 space-y-1">
              <h3 className="font-display text-base font-semibold text-navy">{step.title}</h3>
              <p className="text-sm text-navy/80">{step.body}</p>
              {step.linkTo && step.linkLabel && (
                <Link
                  to={step.linkTo}
                  className="inline-block text-sm font-semibold text-link hover:underline"
                >
                  {step.linkLabel} →
                </Link>
              )}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function StepNumber({ number }: { number: number }) {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-card">
      {number}
    </span>
  );
}
