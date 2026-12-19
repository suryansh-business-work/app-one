/** Who may not come in: people without the portal, and people of another organization, by the page and by the API. */
import { expect, sectionUrl, test } from '../src/fixtures.ts';
import { A, B, people } from '../src/people.ts';
import { portalIds } from '../src/portals.ts';

for (const id of portalIds()) {
  test.describe(id, { tag: `@${id}` }, () => {
    test(`${id}: a member without this portal is refused`, async ({ stack, signIn }) => {
      const { page, api } = await signIn(people.outsider);
      const section = stack.definition.sections[0]!;
      await page.goto(sectionUrl(stack, section.id));
      await expect(page.getByRole('heading', { name: 'Organization not found' })).toBeVisible();
      await expect(page.getByText('You have no organizations yet. Ask your administrator to invite you.')).toBeVisible();
      for (const module of stack.definition.modules) {
        const list = await api.call('GET', `/m/${module.id}`);
        expect(list.status, `GET ${module.id}`).toBe(403);
      }
    });

    test(`${id}: an owner of another organization opens none of its records`, async ({ stack, signIn }) => {
      const inA = await signIn(people.stranger, { org: A.slug });
      await inA.page.goto(sectionUrl(stack, stack.definition.sections[0]!.id));
      await expect(inA.page.getByRole('heading', { name: 'Organization not found' })).toBeVisible();
      const inB = await signIn(people.stranger, { org: B.slug });
      for (const module of stack.definition.modules) {
        const record = stack.ids.get(module.id)?.[0];
        if (!record) continue;
        const path = `/m/${module.id}/${record}`;
        // Through the organization it belongs to, and through the person's own organization.
        expect((await inA.api.call('GET', path)).status, `GET ${path} in A`).toBe(403);
        // A module shown only in `admin` sections is closed to every organization, whoever the record belongs to.
        const sections = stack.definition.sections.filter((s) => s.module === module.id);
        const platformOnly = sections.length > 0 && sections.every((s) => s.admin);
        expect((await inB.api.call('GET', path)).status, `GET ${path} in B`).toBe(platformOnly ? 403 : 404);
        for (const [method, address, body] of [['PUT', path, { version: 1, values: {} }], ['DELETE', `${path}?version=1`, undefined], ['POST', `${path}/restore`, undefined]] as const) {
          expect((await inA.api.call(method, address, body)).status, `${method} ${address} in A`).toBe(403);
          expect([403, 404, 405], `${method} ${address} in B`).toContain((await inB.api.call(method, address, body)).status);
        }
      }
      const all = await signIn(people.platform);
      for (const [module, [record]] of stack.ids) {
        if (record) expect((await all.api.call('GET', `/m/${module}/${record}`)).status, `${module} is untouched`).toBe(200);
      }
    });

    test(`${id}: without a session the API answers 401 and the page goes to sign in`, async ({ stack, browser }) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      const asked: string[] = [];
      await page.route('http://localhost:1/**', (route) => { asked.push(route.request().url()); return route.fulfill({ contentType: 'text/html', body: '<h1>Sign in</h1>' }); });
      await page.goto(sectionUrl(stack, stack.definition.sections[0]!.id));
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      expect(asked[0]).toContain(encodeURIComponent(stack.server.url));
      expect((await fetch(`${stack.server.url}/api/session`)).status).toBe(401);
      await context.close();
    });
  });
}
