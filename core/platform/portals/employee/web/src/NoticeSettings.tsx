/** Which kinds of notices reach me, and how: on the bell of the portal, by email, both or not at all. */
import { Form, FormSubmit, FormSwitch, notifySuccess, useApi, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { Loaded } from './common.tsx';
import { noticeWaysPath, saveNoticeWays, type NoticeWay } from './people.ts';

const schema = y.object({ ways: y.array().of(y.object({ kind: y.string().required(), bell: y.boolean().required(), email: y.boolean().required() })).required() });

export function NoticeSettings() {
  const { org } = usePortal();
  const state = useApi<{ items: NoticeWay[] }>(noticeWaysPath(org.slug));
  return <Loaded state={state}>{({ items }) => <Ways org={org.slug} items={items} />}</Loaded>;
}

function Ways({ org, items }: Readonly<{ org: string; items: NoticeWay[] }>) {
  const form = useSchemaForm(schema, {
    defaultValues: { ways: items.map(({ kind, bell, email }) => ({ kind, bell, email })) },
    onSubmit: async ({ ways }) => {
      await saveNoticeWays(org, Object.fromEntries(ways.map(({ kind, ...way }) => [kind, way])));
      form.reset({ ways });
      notifySuccess('Notice settings saved.');
    },
  });
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Form form={form} label="Notice settings">
        <Typography variant="body2" color="text.secondary">Choose how each kind of notice reaches you. What you switch off on both does not come at all.</Typography>
        {items.map((item, i) => (
          <Box key={item.kind} role="group" aria-label={item.label} sx={{ display: 'grid', gap: 1, alignItems: 'center', gridTemplateColumns: { xs: '1fr', sm: '1fr auto auto' } }}>
            <Box>
              <Typography variant="subtitle2">{item.label}</Typography>
              {item.fixed && <Typography variant="body2" color="text.secondary">Always comes, to keep your salary account safe.</Typography>}
              {!item.canEmail && <Typography variant="body2" color="text.secondary">Only in the portal.</Typography>}
            </Box>
            <FormSwitch name={`ways.${i}.bell`} label="On the bell" disabled={item.fixed} />
            <FormSwitch name={`ways.${i}.email`} label="By email" disabled={item.fixed || !item.canEmail} />
          </Box>
        ))}
        <div><FormSubmit disabled={!form.changed}>Save</FormSubmit></div>
      </Form>
    </Paper>
  );
}
