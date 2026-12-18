/** The shop page: the organization's own shop at `/p/<org>`, open to everybody once it is turned on in the settings. */
import { ApiError, ColorModeProvider, formatMoney, Loading, Problem, ThemeToggle, ToastHost, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { shopApi, ShopContext, type Facts } from './api.ts';
import { CartPage } from './CartPage.tsx';
import { CheckoutPage } from './CheckoutPage.tsx';
import { Footer, Header } from './Frame.tsx';
import { HomePage, SavedPage, TextPage } from './HomePage.tsx';
import { ItemPage } from './ItemPage.tsx';
import { ListPage } from './ListPage.tsx';
import { Nothing } from './parts.tsx';
import { useStored } from './stored.ts';
import { TrackPage } from './TrackPage.tsx';

/** The organization whose shop an address opens, or null for the portal itself. */
export const shopOf = (pathname: string): string | null => /^\/p\/([a-z0-9-]+)(\/|$)/.exec(pathname)?.[1] ?? null;

/** A new page, and another page of a list, starts at its top. */
function ToTop() {
  const { pathname, search } = useLocation();
  useEffect(() => window.scrollTo(0, 0), [pathname, search]);
  return null;
}

function Open({ org, api, facts }: Readonly<{ org: string; api: string; facts: Facts }>) {
  const stored = useStored(org);
  const shop = {
    ...stored, org, api, facts,
    money: (amount: number) => formatMoney(amount, facts.currency),
    image: (id: string) => `${api}/images/${encodeURIComponent(id)}`,
  };
  return (
    <ShopContext.Provider value={shop}>
      <BrowserRouter basename={`/p/${org}`}>
        <ToTop />
        <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default', color: 'text.primary' }}>
          <Header toggle={<ThemeToggle />} />
          <Box component="main" id="main" tabIndex={-1} sx={{ flexGrow: 1, width: '100%', maxWidth: 1240, mx: 'auto', px: 2, py: { xs: 2, md: 3 }, outline: 'none' }}>
            {!facts.open && <Alert severity="info" sx={{ mb: 2 }}>The shop takes no orders at the moment. You can still look around.</Alert>}
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/shop" element={<ListPage />} />
              <Route path="/item/:slug" element={<ItemPage />} />
              <Route path="/cart" element={<CartPage />} />
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/track" element={<TrackPage />} />
              <Route path="/saved" element={<SavedPage />} />
              <Route path="/pages/:slug" element={<TextPage />} />
              <Route path="*" element={<Nothing title="Page not found" text="There is nothing at this address." />} />
            </Routes>
          </Box>
          <Footer />
        </Box>
      </BrowserRouter>
    </ShopContext.Provider>
  );
}

function Shop({ org }: Readonly<{ org: string }>) {
  const api = shopApi(org);
  const { data, error, reload } = useApi<Facts>(api);
  if (data) return <Open org={org} api={api} facts={data} />;
  const closed = error instanceof ApiError && error.status === 404;
  return (
    <Box component="main" sx={{ minHeight: '100vh', bgcolor: 'background.default', color: 'text.primary', p: 3 }}>
      {!error && <Loading />}
      {closed && <Alert severity="info">This shop is not open.</Alert>}
      {error && !closed && <Problem error={error} retry={reload} />}
    </Box>
  );
}

export function StoreApp({ org }: Readonly<{ org: string }>) {
  return <ColorModeProvider><Shop org={org} /><ToastHost /></ColorModeProvider>;
}
