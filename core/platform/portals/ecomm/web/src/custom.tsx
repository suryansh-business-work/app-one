import type { CustomSections } from '@dashapp/platform-ui';
import { CollectionsPage } from './CollectionsPage.tsx';
import { CustomersPage } from './CustomersPage.tsx';
import { Dashboard } from './Dashboard.tsx';
import { LoyaltyPage } from './LoyaltyPage.tsx';
import { OrdersPage } from './orders/OrdersPage.tsx';
import { ProductsPage } from './products/ProductsPage.tsx';
import { CartsPage } from './programs/CartsPage.tsx';
import { CreditPage } from './programs/CreditPage.tsx';
import { GiftCardsPage } from './programs/GiftCardsPage.tsx';
import { PostcodesPage } from './programs/PostcodesPage.tsx';
import { ReferralsPage } from './programs/ReferralsPage.tsx';
import { ReturnsPage } from './returns/ReturnsPage.tsx';
import { ReviewsPage } from './ReviewsPage.tsx';
import { SettingsPage } from './SettingsPage.tsx';
import { StockAlertsPage } from './StockAlertsPage.tsx';
import { StockPage } from './StockPage.tsx';

/** The shop's own pages, by section id of portal.json. Payments, coupons, categories, brands, filters, shop pages, occasions, gift card designs, emails and the rates use the engine's record pages. */
export const custom: CustomSections = {
  overview: Dashboard,
  orders: OrdersPage,
  returns: ReturnsPage,
  customers: CustomersPage,
  loyalty: LoyaltyPage,
  'store-credit': CreditPage,
  'gift-cards': GiftCardsPage,
  referrals: ReferralsPage,
  carts: CartsPage,
  postcodes: PostcodesPage,
  products: ProductsPage,
  stock: StockPage,
  collections: CollectionsPage,
  reviews: ReviewsPage,
  'stock-alerts': StockAlertsPage,
  settings: SettingsPage,
};
