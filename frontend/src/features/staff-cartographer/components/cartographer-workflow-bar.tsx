import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChicagoStar } from '@/components/ui/chicago-star';
import { t } from '@/locales/en';
import type { CartographerRace, CartographerStats } from '../types';
import { readWorkflowCollapsed, writeWorkflowCollapsed } from '../utils/cartographer-tour';
import { workflowStages, type WorkflowStageId } from '../utils/cartographer-workflow';

const STAGE_LABEL: Record<WorkflowStageId, Parameters<typeof t>[0]> = {
  venues: 'staff.cartographer.workflow.venues',
  routes: 'staff.cartographer.workflow.routes',
  teams: 'staff.cartographer.workflow.teams',
  print: 'staff.cartographer.workflow.print',
};

interface CartographerWorkflowBarProps {
  stats: CartographerStats | undefined;
  /** The race the stars are measured for; null falls back to the totals over every active plan. */
  race: CartographerRace | null;
  /** The signed-in user; without one the collapsed choice is not remembered. */
  userId?: number;
}

/**
 * The four stars of the Chicago flag between two flag-blue bars, one per
 * Cartographer stage. A star is solid once its stage is done; each stage
 * links to its workspace. Collapses to one line, remembered per user.
 */
export function CartographerWorkflowBar({ stats, race, userId }: CartographerWorkflowBarProps) {
  const bodyId = useId();
  const [state, setState] = useState(() => ({
    userId,
    collapsed: userId !== undefined && readWorkflowCollapsed(userId),
  }));
  let { collapsed } = state;
  // The user can arrive after the first render: read their stored choice then.
  if (state.userId !== userId) {
    collapsed = userId !== undefined && readWorkflowCollapsed(userId);
    setState({ userId, collapsed });
  }

  const stages = workflowStages(stats, race);
  const done = stages.filter((stage) => stage.done).length;
  const summary = t('staff.cartographer.workflow.summary', { done });
  const heading = race
    ? t('staff.cartographer.workflow.forRace', { race: race.name })
    : t('staff.cartographer.workflow.label');

  function toggle() {
    const next = !collapsed;
    setState({ userId, collapsed: next });
    if (userId !== undefined) writeWorkflowCollapsed(userId, next);
  }

  return (
    <section
      data-tour="cartographer-workflow"
      aria-label={t('staff.cartographer.workflow.label')}
      className="rounded-lg border border-flag bg-card py-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 pb-1.5">
        <p className="min-w-0 text-sm font-semibold text-navy [overflow-wrap:anywhere]">
          {collapsed ? summary : heading}
        </p>
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          onClick={toggle}
          className="text-sm font-semibold text-link hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
        >
          {collapsed ? t('staff.cartographer.workflow.expand') : t('staff.cartographer.workflow.collapse')}
        </button>
      </div>
      <div id={bodyId} hidden={collapsed}>
        <p className="sr-only">{summary}</p>
        <div className="h-[13px] bg-flag lg:h-4" />
        <ol className="grid grid-cols-4 gap-1 px-1 py-1.5">
          {stages.map((stage) => (
            <li key={stage.id} className="min-w-0">
              <Link
                to={stage.to}
                data-stage={stage.id}
                data-done={stage.done}
                className="flex min-w-0 flex-col items-center gap-0.5 rounded px-0.5 py-1 hover:bg-flag/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
              >
                <ChicagoStar filled={stage.done} className="h-9 w-9 lg:h-11 lg:w-11" />
                <span className="max-w-full text-center text-[11px] font-semibold leading-tight text-navy [overflow-wrap:anywhere] lg:text-xs">
                  {t(STAGE_LABEL[stage.id])}
                  <span className="sr-only">
                    {' '}
                    ({stage.done ? t('staff.cartographer.workflow.ready') : t('staff.cartographer.workflow.todo')})
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
        <div className="h-[13px] bg-flag lg:h-4" />
      </div>
    </section>
  );
}
