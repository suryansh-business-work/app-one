/**
 * The icons a category can wear, by the name it stores. An icon may also be the address of an image, or a name this
 * list does not know (an app may have it): then the name is shown.
 */
import AccessTime from '@mui/icons-material/AccessTimeOutlined';
import AcUnit from '@mui/icons-material/AcUnitOutlined';
import Apartment from '@mui/icons-material/ApartmentOutlined';
import AutoStories from '@mui/icons-material/AutoStoriesOutlined';
import BakeryDining from '@mui/icons-material/BakeryDiningOutlined';
import BeachAccess from '@mui/icons-material/BeachAccessOutlined';
import Brush from '@mui/icons-material/BrushOutlined';
import Build from '@mui/icons-material/BuildOutlined';
import BusinessCenter from '@mui/icons-material/BusinessCenterOutlined';
import Cake from '@mui/icons-material/CakeOutlined';
import CameraAlt from '@mui/icons-material/CameraAltOutlined';
import Campaign from '@mui/icons-material/CampaignOutlined';
import Category from '@mui/icons-material/CategoryOutlined';
import Celebration from '@mui/icons-material/CelebrationOutlined';
import Chair from '@mui/icons-material/ChairOutlined';
import Checkroom from '@mui/icons-material/CheckroomOutlined';
import ChildCare from '@mui/icons-material/ChildCareOutlined';
import CleaningServices from '@mui/icons-material/CleaningServicesOutlined';
import Computer from '@mui/icons-material/ComputerOutlined';
import ContentCut from '@mui/icons-material/ContentCutOutlined';
import Construction from '@mui/icons-material/ConstructionOutlined';
import DirectionsBike from '@mui/icons-material/DirectionsBikeOutlined';
import DirectionsCar from '@mui/icons-material/DirectionsCarOutlined';
import Event from '@mui/icons-material/EventOutlined';
import Favorite from '@mui/icons-material/FavoriteBorderOutlined';
import FitnessCenter from '@mui/icons-material/FitnessCenterOutlined';
import Flight from '@mui/icons-material/FlightOutlined';
import Forest from '@mui/icons-material/ForestOutlined';
import Gavel from '@mui/icons-material/GavelOutlined';
import Groups from '@mui/icons-material/GroupsOutlined';
import Handyman from '@mui/icons-material/HandymanOutlined';
import Headphones from '@mui/icons-material/HeadphonesOutlined';
import Home from '@mui/icons-material/HomeOutlined';
import Hotel from '@mui/icons-material/HotelOutlined';
import Icecream from '@mui/icons-material/IcecreamOutlined';
import Inventory from '@mui/icons-material/Inventory2Outlined';
import LocalBar from '@mui/icons-material/LocalBarOutlined';
import LocalCafe from '@mui/icons-material/LocalCafeOutlined';
import LocalFlorist from '@mui/icons-material/LocalFloristOutlined';
import LocalHospital from '@mui/icons-material/LocalHospitalOutlined';
import LocalLaundryService from '@mui/icons-material/LocalLaundryServiceOutlined';
import LocalOffer from '@mui/icons-material/LocalOfferOutlined';
import LocalShipping from '@mui/icons-material/LocalShippingOutlined';
import Medication from '@mui/icons-material/MedicationOutlined';
import MenuBook from '@mui/icons-material/MenuBookOutlined';
import Movie from '@mui/icons-material/MovieOutlined';
import MusicNote from '@mui/icons-material/MusicNoteOutlined';
import Palette from '@mui/icons-material/PaletteOutlined';
import Park from '@mui/icons-material/ParkOutlined';
import Payments from '@mui/icons-material/PaymentsOutlined';
import Pets from '@mui/icons-material/PetsOutlined';
import PhoneIphone from '@mui/icons-material/PhoneIphoneOutlined';
import Plumbing from '@mui/icons-material/PlumbingOutlined';
import Pool from '@mui/icons-material/PoolOutlined';
import Print from '@mui/icons-material/PrintOutlined';
import Restaurant from '@mui/icons-material/RestaurantOutlined';
import School from '@mui/icons-material/SchoolOutlined';
import Science from '@mui/icons-material/ScienceOutlined';
import SelfImprovement from '@mui/icons-material/SelfImprovementOutlined';
import Shield from '@mui/icons-material/ShieldOutlined';
import ShoppingBag from '@mui/icons-material/ShoppingBagOutlined';
import ShoppingCart from '@mui/icons-material/ShoppingCartOutlined';
import Spa from '@mui/icons-material/SpaOutlined';
import SportsCricket from '@mui/icons-material/SportsCricketOutlined';
import SportsEsports from '@mui/icons-material/SportsEsportsOutlined';
import SportsSoccer from '@mui/icons-material/SportsSoccerOutlined';
import Star from '@mui/icons-material/StarBorderOutlined';
import Storefront from '@mui/icons-material/StorefrontOutlined';
import SupportAgent from '@mui/icons-material/SupportAgentOutlined';
import TheaterComedy from '@mui/icons-material/TheaterComedyOutlined';
import Toys from '@mui/icons-material/ToysOutlined';
import Tv from '@mui/icons-material/TvOutlined';
import VolunteerActivism from '@mui/icons-material/VolunteerActivismOutlined';
import Watch from '@mui/icons-material/WatchOutlined';
import Wifi from '@mui/icons-material/WifiOutlined';
import Work from '@mui/icons-material/WorkOutlineOutlined';
import Yard from '@mui/icons-material/YardOutlined';
import { useFormField } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import type { SvgIconProps } from '@mui/material/SvgIcon';
import TextField from '@mui/material/TextField';
import type { ComponentType } from 'react';
import { isHttpUrl } from './schemas.ts';

export const ICONS: Record<string, ComponentType<SvgIconProps>> = {
  access_time: AccessTime, ac_unit: AcUnit, apartment: Apartment, auto_stories: AutoStories, bakery_dining: BakeryDining, beach_access: BeachAccess, brush: Brush, build: Build,
  business_center: BusinessCenter, cake: Cake, camera_alt: CameraAlt, campaign: Campaign, category: Category, celebration: Celebration, chair: Chair, checkroom: Checkroom,
  child_care: ChildCare, cleaning_services: CleaningServices, computer: Computer, construction: Construction, content_cut: ContentCut, directions_bike: DirectionsBike,
  directions_car: DirectionsCar, event: Event, favorite: Favorite, fitness_center: FitnessCenter, flight: Flight, forest: Forest, gavel: Gavel, groups: Groups, handyman: Handyman,
  headphones: Headphones, home: Home, hotel: Hotel, icecream: Icecream, inventory_2: Inventory, local_bar: LocalBar, local_cafe: LocalCafe, local_florist: LocalFlorist,
  local_hospital: LocalHospital, local_laundry_service: LocalLaundryService, local_offer: LocalOffer, local_shipping: LocalShipping, medication: Medication, menu_book: MenuBook,
  movie: Movie, music_note: MusicNote, palette: Palette, park: Park, payments: Payments, pets: Pets, phone_iphone: PhoneIphone, plumbing: Plumbing, pool: Pool, print: Print,
  restaurant: Restaurant, school: School, science: Science, self_improvement: SelfImprovement, shield: Shield, shopping_bag: ShoppingBag, shopping_cart: ShoppingCart, spa: Spa,
  sports_cricket: SportsCricket, sports_esports: SportsEsports, sports_soccer: SportsSoccer, star: Star, storefront: Storefront, support_agent: SupportAgent,
  theater_comedy: TheaterComedy, toys: Toys, tv: Tv, volunteer_activism: VolunteerActivism, watch: Watch, wifi: Wifi, work: Work, yard: Yard,
};
const NAMES = Object.keys(ICONS);
const words = (name: string) => name.replaceAll('_', ' ');

/** The icon itself, the image behind an address, or nothing for a name this list does not know. */
export function IconOf({ name }: Readonly<{ name: string }>) {
  if (isHttpUrl(name)) return <img src={name} alt="" width={24} height={24} style={{ objectFit: 'contain' }} />;
  const Icon = ICONS[name];
  return Icon ? <Icon aria-hidden data-testid={`icon-${name}`} /> : null;
}

/** Picks an icon by looking for its name, or takes the address of an image. */
export function IconField({ name, label, help }: Readonly<{ name: string; label: string; help: string }>) {
  const { value, onChange, onBlur, inputRef, error } = useFormField<string>(name);
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
      <Autocomplete
        freeSolo
        fullWidth
        onBlur={onBlur}
        options={NAMES}
        inputValue={value}
        onInputChange={(_, next) => onChange(next)}
        filterOptions={(all, { inputValue }) => all.filter((n) => words(n).includes(words(inputValue.trim().toLowerCase())))}
        renderOption={({ key, ...props }, name) => (
          <Box component="li" key={key} {...props} sx={{ display: 'flex', gap: 1.5 }}>
            <IconOf name={name} />
            {words(name)}
          </Box>
        )}
        renderInput={(params) => <TextField {...params} name={name} inputRef={inputRef} label={label} error={Boolean(error)} helperText={error ?? help} />}
      />
      <Box sx={{ width: 24, pt: 1 }}><IconOf name={value} /></Box>
    </Stack>
  );
}
