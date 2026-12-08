import React from "react";
import { SvgIcons } from "./svgIcons";
import {
  AlertOctagon,
  Archive,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  AtSign,
  Ban,
  BarChart2,
  Bell,
  Box,
  Building2,
  Calendar,
  CalendarCheck,
  CalendarPlus,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Circle,
  CircleCheck,
  CircleDot,
  CircleMinus,
  CircleSlash,
  CircleX,
  ClipboardList,
  Cloud,
  Code2,
  Columns2,
  Copy,
  CornerDownLeft,
  Download,
  Droplet,
  Ellipsis,
  EyeOff,
  FilePlus,
  FileText,
  Flag,
  FolderPlus,
  FolderSymlink,
  GitFork,
  Globe,
  GripVertical,
  HelpCircle,
  Home,
  Hourglass,
  Image,
  Info,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  List,
  ListFilter,
  ListPlus,
  LogOut,
  Mail,
  Maximize2,
  MessageSquare,
  PanelLeft,
  Paperclip,
  Pencil,
  Play,
  Plus,
  PlusCircle,
  Search,
  Settings,
  Share2,
  Signal,
  Smile,
  Sparkles,
  Star,
  Sticker,
  SwitchCamera,
  TableProperties,
  Tag,
  Trash2,
  Trophy,
  User,
  UserPlus,
  Users,
  Wand2,
  Wind,
  X,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

type EmIcon = (props: LucideProps) => React.ReactElement;

function asEm(Icon: LucideIcon, extra?: Partial<LucideProps>): EmIcon {
  return function EmIconWrapper(props: LucideProps) {
    return <Icon size="1em" strokeWidth={1.75} {...extra} {...props} />;
  };
}

const ListUlEm = asEm(List);
const CalendarEm = asEm(Calendar);
const DashboardEm = asEm(LayoutDashboard);
const PlusEm = asEm(Plus);
const ChevronDownEm = asEm(ChevronDown);
const ChevronUpEm = asEm(ChevronUp);
const ChevronRightEm = asEm(ChevronRight);
const SearchEm = asEm(Search);
const SettingsEm = asEm(Settings);
const PanelLeftEm = asEm(PanelLeft);
const HomeEm = asEm(Home);
const EllipsisEm = asEm(Ellipsis);
const LayersEm = asEm(Layers);
const ColumnsEm = asEm(Columns2);
const FilterEm = asEm(ListFilter);
const UserEm = asEm(User);
const UsersEm = asEm(Users);
const CheckCircleEm = asEm(CircleCheck);
const XEm = asEm(X);
const LogOutEm = asEm(LogOut);
const StarEm = asEm(Star);
const LayoutGridEm = asEm(LayoutGrid);
const CodeEm = asEm(Code2);
const ArrowDownRightEm = asEm(ArrowDownRight);
const CircleDotEm = asEm(CircleDot);
const ImageEm = asEm(Image);
const Share2Em = asEm(Share2);
const GripEm = asEm(GripVertical);
const CalendarPlusEm = asEm(CalendarPlus);
const FlagEm = asEm(Flag);
const FlagFillEm = asEm(Flag, { fill: "currentColor" });
const CommentEm = asEm(MessageSquare);
const UserPlusEm = asEm(UserPlus);
const CircleXEm = asEm(CircleX);
const CheckEm = asEm(Check);
const BanEm = asEm(Ban);
const CheckCircleSolidEm = asEm(CheckCircle2);
const ReturnLeftEm = asEm(CornerDownLeft);
const PaperclipEm = asEm(Paperclip);
const CalendarCheckEm = asEm(CalendarCheck);
const BarChartEm = asEm(BarChart2);
const SmileEm = asEm(Smile);
const FileTextEm = asEm(FileText);
const ListPlusEm = asEm(ListPlus);
const WandEm = asEm(Wand2);
const AtSignEm = asEm(AtSign);
const ArrowUpRightEm = asEm(ArrowUpRight);
const PlusCircleEm = asEm(PlusCircle);
const SignalEm = asEm(Signal);
const CircleSlashEm = asEm(CircleSlash);
const TrophyEm = asEm(Trophy);
const TableEm = asEm(TableProperties);
const TagEm = asEm(Tag);
const StickerEm = asEm(Sticker);
const ArrowLeftEm = asEm(ArrowLeft);
const SwitchEm = asEm(SwitchCamera);
const CircleEm = asEm(Circle);
const PlayEm = asEm(Play);
const HourglassEm = asEm(Hourglass);
const Link2Em = asEm(Link2);
const SparklesEm = asEm(Sparkles);
const DotFillEm = asEm(Circle, { fill: "currentColor" });
const CheckSquareEm = asEm(CheckSquare);
const CircleMinusEm = asEm(CircleMinus);
const StopEm = asEm(AlertOctagon);
const PencilEm = asEm(Pencil);
const DropletEm = asEm(Droplet);
const EyeOffEm = asEm(EyeOff);
const CopyEm = asEm(Copy);
const WindEm = asEm(Wind);
const InfoEm = asEm(Info);
const BoxEm = asEm(Box);
const MailEm = asEm(Mail);
const ArchiveEm = asEm(Archive);
const TrashEm = asEm(Trash2);
const FilePlusEm = asEm(FilePlus);
const ClipboardListEm = asEm(ClipboardList);
const FolderPlusEm = asEm(FolderPlus);
const FolderShareEm = asEm(FolderSymlink);
const ImportEm = asEm(Download);
const ExpandEm = asEm(Maximize2);
const ForkEm = asEm(GitFork);
const GlobeEm = asEm(Globe);
const BuildingEm = asEm(Building2);
const BellEm = asEm(Bell);
const CloudEm = asEm(Cloud);
const HelpEm = asEm(HelpCircle);

export const Icons = {
  ListUlicon: ListUlEm,
  CalendarIcon: CalendarEm,
  DashboardIcon: DashboardEm,
  BoardIcon: SvgIcons.Board,
  TeableIcon: SvgIcons.Table,
  GantIcon: SvgIcons.HorizontalChart,
  PlusIco: PlusEm,
  SliderHorizontal: SvgIcons.SlidersHorizontal,
  ArrowDownIcon: ChevronDownEm,
  ArrowUpIcon: ChevronUpEm,
  SearchIcon: SearchEm,
  SettingsIcon: SettingsEm,
  SidebarExpandIcon: PanelLeftEm,
  HomePageIndicatorIcon: HomeEm,
  DotsIcon: EllipsisEm,
  LayersIcon: LayersEm,
  CollapseIcon: SvgIcons.TwoDotsWithArc,
  ColumnsIcon: ColumnsEm,
  FilterIcon: FilterEm,
  PersonIcon: UserEm,
  UsersIcon: UsersEm,
  CheckIcon: CheckCircleEm,
  CloseXIcon: XEm,
  TeamIcon: UsersEm,
  Logout: LogOutEm,
  IoIosMore: EllipsisEm,
  Star: StarEm,
  LayoutCentered: LayoutGridEm,
  Close: XEm,
  CodeSquare: CodeEm,
  PiArrowLineDownRight: ArrowDownRightEm,
  FaRegCircleDot: CircleDotEm,
  CiImageOn: ImageEm,
  CiShare2: Share2Em,
  IoMdArrowDropdown: ChevronDownEm,
  IoMdArrowDropright: ChevronRightEm,
  RiDraggable: GripEm,
  LuCalendarPlus: CalendarPlusEm,
  CgFlagAlt: FlagEm,
  MdOutlineModeComment: CommentEm,
  PiDotsThreeBold: EllipsisEm,
  HiOutlineUserAdd: UserPlusEm,
  IoMdCloseCircle: CircleXEm,
  RiFlag2Fill: FlagFillEm,
  RiFlag2Line: FlagEm,
  IoMdCheckmark: CheckEm,
  MdDoNotDisturbAlt: BanEm,
  IoRadioButtonOn: CircleDotEm,
  IoCheckmarkCircle: CheckCircleSolidEm,
  BsArrowReturnLeft: ReturnLeftEm,

  // added new Icons
  AttachmentIcon: PaperclipEm,
  CalendarTopIcon: CalendarEm,
  CalendarChackedIcon: CalendarCheckEm,
  CloseIcon: XEm,
  ColumnIcon: ColumnsEm,
  DashboardTopIcon: BarChartEm,
  EmotionIcon: SmileEm,
  EmptyDocIcon: FileTextEm,
  FlagIcon: FlagEm,
  HouseIcon: HomeEm,
  ListPlusIcon: ListPlusEm,
  MagicWandIcon: WandEm,
  MentionIcon: AtSignEm,
  MentionArrowIcon: ArrowUpRightEm,
  PeopleIcon: UsersEm,
  PlusIcon: PlusEm,
  PlusCircleIcon: PlusCircleEm,
  SearchTopIcon: SearchEm,
  SignalIcon: SignalEm,
  SlashCircleIcon: CircleSlashEm,
  TrophyIcon: TrophyEm,
  TableIcon: TableEm,
  TagIcon: TagEm,
  ThreeDotsIcon: EllipsisEm,
  GridDotsIcon: LayoutGridEm,
  CheckCircleIcon: CheckCircleEm,
  Emoji: StickerEm,
  Check: CheckEm,
  ArrowLeft: ArrowLeftEm,
  People: UsersEm,
  ArrowHorizontal: ArrowDownRightEm,
  Switch: SwitchEm,
  ImageImg: ImageEm,
  EmptyCircle: CircleEm,
  Play: PlayEm,
  Hourglass: HourglassEm,
  Relationship: Link2Em,
  CircleStar: SparklesEm,
  ArrowForward: ChevronRightEm,
  DotFill: DotFillEm,
  SquaresFour: LayoutGridEm,
  CheckboxOutline: CheckSquareEm,
  Blocked: CircleMinusEm,
  Stop: StopEm,
  ListOutline: ListUlEm,
  PlayWorkspace: PlayEm,
  Pencil: PencilEm,
  Drop: DropletEm,
  PlusNew: PlusEm,
  StarNew: StarEm,
  Hide: EyeOffEm,
  Copy: CopyEm,
  WindArrow: WindEm,
  Info: InfoEm,
  Box: BoxEm,
  Envelope: MailEm,
  Archive: ArchiveEm,
  Trash: TrashEm,
  DocAdd: FilePlusEm,
  From: ClipboardListEm,
  FolderPlus: FolderPlusEm,
  FolderShare: FolderShareEm,
  Import: ImportEm,
  House: HomeEm,
  FullScreen: ExpandEm,
  Forked: ForkEm,
  TbPlanet: GlobeEm,
  BiBuildings: BuildingEm,
  PiBell: BellEm,
  Cloud: CloudEm,
  PersonPlus: UserPlusEm,
  Question: HelpEm,
  CheckM: CheckEm,
  Upgrade: SparklesEm,

  // New icons SVG
  AiIcon: SvgIcons.Ai,
  AlarmIcon: SvgIcons.Alarm,
  AppsIcon: SvgIcons.Apps,
  CommentIcon: SvgIcons.Comment,
  CreateDocIcon: SvgIcons.CreateDoc,
  DocIcon: SvgIcons.Doc,
  DocMenuIcon: SvgIcons.DocMenu,
  DotIcon: SvgIcons.Dot,
  HomeIcon: SvgIcons.Home,
  InboxIcon: SvgIcons.Inbox,
  NotePadIcon: SvgIcons.NotePad,
  RingingIcon: SvgIcons.Ringing,
  SortIcon: SvgIcons.Sort,
  StopWatchIcon: SvgIcons.StopWatch,
  WhiteboardIcon: SvgIcons.Whiteboard,
  TabIcon: SvgIcons.Tab,
  NewTabIcon: SvgIcons.NewTab,
  EnterIcon: SvgIcons.Enter,
  AttachIcon: SvgIcons.Attach,
};
