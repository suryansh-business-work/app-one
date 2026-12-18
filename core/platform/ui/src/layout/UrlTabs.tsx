import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { useCallback, useId, useRef, type ReactElement, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { t } from '../i18n/texts.ts';

/** The query key tabs are kept in. A second, independent strip on the same page passes its own (`selectedtab_x`). */
export const TAB_PARAM = 'selectedtab';

export type TabItem = {
  value: string;
  label: string;
  /** A count beside the label ("Contacts 3"). */
  count?: number | null;
  icon?: ReactNode;
  disabled?: boolean;
  /** What the tab shows; only the active tab's content is rendered. */
  content?: ReactNode;
};

export type TabParam = { value: string; onChange: (value: string) => void; hrefOf: (value: string) => string };

/**
 * A tab selection kept in the URL (`?selectedtab=`), so a reload, a shared link and Back land on the same tab. A value
 * the tabs do not offer resolves to `fallback`. Switching replaces the history entry (a tab is a view of the page,
 * not a place).
 */
export function useTabParam(items: readonly Pick<TabItem, 'value' | 'disabled'>[], fallback: string, param = TAB_PARAM): TabParam {
  const [params, setParams] = useSearchParams();
  const raw = params.get(param);
  const value = items.find((item) => item.value === raw && !item.disabled)?.value ?? fallback;
  const latest = useRef(params);
  latest.current = params;
  const apply = useRef(setParams);
  apply.current = setParams;

  const onChange = useCallback((next: string) => {
    const copy = new URLSearchParams(latest.current);
    copy.set(param, next);
    apply.current(copy, { replace: true });
  }, [param]);
  const hrefOf = useCallback((next: string) => {
    const copy = new URLSearchParams(latest.current);
    copy.set(param, next);
    return `?${copy.toString()}`;
  }, [param]);

  return { value, onChange, hrefOf };
}

type Props = Readonly<{
  items: readonly TabItem[];
  /** The tab when the URL names none (default the first). */
  fallback?: string;
  param?: string;
  /** Accessible name of the strip ("Lead sections"). */
  label: string;
  /** Renders the active tab instead of `items[].content`. */
  children?: (value: string) => ReactNode;
}>;

/**
 * Scrollable tabs kept in the URL, with counts; renders only the active tab's panel (others are not mounted, so a tab
 * loads its data when opened).
 */
export function UrlTabs({ items, fallback, param = TAB_PARAM, label, children }: Props) {
  const first = items.find((item) => !item.disabled)?.value ?? '';
  const tabs = useTabParam(items, fallback ?? first, param);
  const id = useId();
  const active = items.find((item) => item.value === tabs.value);
  const panel = children ? children(tabs.value) : active?.content;

  return (
    <Box sx={{ minWidth: 0 }}>
      <Tabs
        value={active ? tabs.value : false}
        onChange={(_, next: string) => tabs.onChange(next)}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
        aria-label={label}
        sx={{ borderBottom: 1, borderColor: 'divider', minHeight: 40, '& .MuiTab-root': { minHeight: 40, py: 0.5 } }}
      >
        {items.map((item) => (
          <Tab
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            id={`${id}-tab-${item.value}`}
            aria-controls={`${id}-panel-${item.value}`}
            icon={item.icon as ReactElement | undefined}
            iconPosition="start"
            label={item.count === undefined || item.count === null ? item.label : (
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                {item.label}
                <Chip label={item.count} size="small" sx={{ height: 18, fontSize: '0.6875rem' }} aria-label={t('{{count}} items', { count: item.count })} />
              </Box>
            )}
          />
        ))}
      </Tabs>
      {active && (
        <Box role="tabpanel" id={`${id}-panel-${tabs.value}`} aria-labelledby={`${id}-tab-${tabs.value}`} sx={{ pt: 1.5, minWidth: 0 }}>
          {panel}
        </Box>
      )}
    </Box>
  );
}
