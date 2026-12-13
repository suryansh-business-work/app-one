import AccountTree from '@mui/icons-material/AccountTreeOutlined';
import Article from '@mui/icons-material/ArticleOutlined';
import AttachMoney from '@mui/icons-material/AttachMoneyOutlined';
import Badge from '@mui/icons-material/BadgeOutlined';
import BarChart from '@mui/icons-material/BarChartOutlined';
import Block from '@mui/icons-material/BlockOutlined';
import BugReport from '@mui/icons-material/BugReportOutlined';
import Business from '@mui/icons-material/BusinessOutlined';
import CalendarMonth from '@mui/icons-material/CalendarMonthOutlined';
import Call from '@mui/icons-material/CallOutlined';
import Campaign from '@mui/icons-material/CampaignOutlined';
import Category from '@mui/icons-material/CategoryOutlined';
import Chat from '@mui/icons-material/ChatOutlined';
import Checklist from '@mui/icons-material/ChecklistOutlined';
import Cloud from '@mui/icons-material/CloudOutlined';
import Code from '@mui/icons-material/CodeOutlined';
import Dashboard from '@mui/icons-material/DashboardOutlined';
import Description from '@mui/icons-material/DescriptionOutlined';
import Dns from '@mui/icons-material/DnsOutlined';
import Email from '@mui/icons-material/EmailOutlined';
import ErrorOutline from '@mui/icons-material/ErrorOutlineOutlined';
import EventNote from '@mui/icons-material/EventNoteOutlined';
import Flag from '@mui/icons-material/FlagOutlined';
import FilterAlt from '@mui/icons-material/FilterAltOutlined';
import Group from '@mui/icons-material/GroupOutlined';
import History from '@mui/icons-material/HistoryOutlined';
import Hub from '@mui/icons-material/HubOutlined';
import Image from '@mui/icons-material/ImageOutlined';
import Insights from '@mui/icons-material/InsightsOutlined';
import Key from '@mui/icons-material/KeyOutlined';
import Language from '@mui/icons-material/LanguageOutlined';
import Link from '@mui/icons-material/LinkOutlined';
import ListAlt from '@mui/icons-material/ListAltOutlined';
import LocalOffer from '@mui/icons-material/LocalOfferOutlined';
import LocationOn from '@mui/icons-material/LocationOnOutlined';
import Monitor from '@mui/icons-material/MonitorHeartOutlined';
import Notifications from '@mui/icons-material/NotificationsOutlined';
import Payments from '@mui/icons-material/PaymentsOutlined';
import Person from '@mui/icons-material/PersonOutlined';
import Policy from '@mui/icons-material/PolicyOutlined';
import Psychology from '@mui/icons-material/PsychologyOutlined';
import Receipt from '@mui/icons-material/ReceiptLongOutlined';
import Rocket from '@mui/icons-material/RocketLaunchOutlined';
import School from '@mui/icons-material/SchoolOutlined';
import Science from '@mui/icons-material/ScienceOutlined';
import Search from '@mui/icons-material/SearchOutlined';
import Security from '@mui/icons-material/SecurityOutlined';
import Send from '@mui/icons-material/SendOutlined';
import Settings from '@mui/icons-material/SettingsOutlined';
import Speed from '@mui/icons-material/SpeedOutlined';
import Star from '@mui/icons-material/StarOutlineOutlined';
import SupportAgent from '@mui/icons-material/SupportAgentOutlined';
import Task from '@mui/icons-material/TaskAltOutlined';
import Timeline from '@mui/icons-material/TimelineOutlined';
import TrendingUp from '@mui/icons-material/TrendingUpOutlined';
import Tune from '@mui/icons-material/TuneOutlined';
import Upload from '@mui/icons-material/UploadFileOutlined';
import Wallet from '@mui/icons-material/AccountBalanceWalletOutlined';
import Webhook from '@mui/icons-material/WebhookOutlined';
import WorkOutline from '@mui/icons-material/WorkOutlineOutlined';
import type { SvgIconComponent } from '@mui/icons-material';
import type { Section } from '../types.ts';

/**
 * Icons for the collapsed (icon) navigation. Sections carry no icon of their own, so one is picked from words in the
 * section's id: the first rule that matches wins, so specific words come before general ones.
 */
const RULES: ReadonlyArray<readonly [RegExp, SvgIconComponent]> = [
  [/dashboard|overview/, Dashboard],
  [/error|failed|problem|incident/, ErrorOutline],
  [/alert|notice|notification|reminder/, Notifications],
  [/block|(^|-)ban(-|$)|appeal|grievance/, Block],
  [/history|(^|-)logs?(-|$)|activity|audit/, History],
  [/api|code|explorer|component|screen/, Code],
  [/webhook/, Webhook],
  [/key|secret|otp|login|session/, Key],
  [/security|consent|deletion|ssl|lock|private/, Security],
  [/polic|compliance|legal|contract/, Policy],
  [/dns|domain|host|(^|-)port(-|$)|server|environment|backup/, Dns],
  [/cloud|deploy|release|package|startup/, Cloud],
  [/monitor|health|runtime|status|check/, Monitor],
  [/limit|rate|speed|usage/, Speed],
  [/test|science|research|quality/, Science],
  [/(^|-)ai(-|$)|model|prompt|agent|learning/, Psychology],
  [/integration|connection|hub|channel|slack/, Hub],
  [/mail|inbox|newsletter|subscriber/, Email],
  [/chat|message|ticket|repl|(^|-)live(-|$)/, Chat],
  [/call|phone/, Call],
  [/support|desk|faq|help|solution/, SupportAgent],
  [/campaign|broadcast|announce|banner|newsroom/, Campaign],
  [/send|outbox|deliver/, Send],
  [/funnel|pipeline|stage|flow|sequence/, FilterAlt],
  [/lead|deal|growth|revenue|target|goal/, TrendingUp],
  [/insight|analytic|report|tracking|clickstream|retention/, Insights],
  [/chart|(^|-)stats?(-|$)|metric/, BarChart],
  [/payroll|payslip|salary|compensation|deduction|round-off/, Payments],
  [/payment|payout|withdraw|refund|bank|money|ledger|wallet/, Wallet],
  [/invoice|expense|cost|budget|receipt/, Receipt],
  [/price|plan|coupon|offer|profit/, LocalOffer],
  [/finance|account/, AttachMoney],
  [/member|people|user|team|audience|partner|contact|org-chart/, Group],
  [/employee|staff|badge|role/, Badge],
  [/candidate|career|job|application|hiring/, WorkOutline],
  [/leave|holiday|calendar|schedule/, CalendarMonth],
  [/training|enrollment|course|school/, School],
  [/department|structure|tree/, AccountTree],
  [/company|business|rental/, Business],
  [/location|map|geo/, LocationOn],
  [/task|todo|approval|checklist|milestone/, Task],
  [/project|work-rule/, Checklist],
  [/feature|flag/, Flag],
  [/review|rating|star/, Star],
  [/media|image|asset|gallery/, Image],
  [/upload|import/, Upload],
  [/document|file|article|blog|post|content|page|fragment/, Article],
  [/template|form|survey|entries|submission/, Description],
  [/site|website|navigation/, Language],
  [/categor|tag/, Category],
  [/event|timeline|update/, Timeline],
  [/guide|library/, EventNote],
  [/product|launch/, Rocket],
  [/search|verifier|validation/, Search],
  [/preference|setting|config/, Settings],
  [/field|option/, Tune],
  [/record|list|registry/, ListAlt],
  [/(^|-)links?(-|$)/, Link],
  [/my-|profile|person/, Person],
];

const BY_KIND: Partial<Record<Section['kind'], SvgIconComponent>> = {
  overview: Dashboard, members: Group, events: History, activity: History, module: ListAlt,
};

/** The icon shown for a section when the navigation is collapsed to icons. */
export function sectionIcon(section: Pick<Section, 'id' | 'kind'>): SvgIconComponent {
  const id = section.id.toLowerCase();
  if (section.kind === 'overview') return Dashboard;
  return RULES.find(([pattern]) => pattern.test(id))?.[1] ?? BY_KIND[section.kind] ?? Article;
}
