import {
  Banknote,
  ChartColumn,
  CheckSquare,
  Flag,
  House,
  Link2,
  Mail,
  Plus,
  Settings,
  Target,
  Users,
  type LucideIcon,
} from "lucide-react"

/**
 * One icon per v2 menu item, by id: the sidebar's own icons, plus the two the search
 * window uses for Tasks and Log a gift (the sidebar shows those without an icon).
 * An id with no icon here is drawn without one.
 */
export const MENU_ICONS: Record<string, LucideIcon> = {
  home: House,
  donors: Users,
  tasks: CheckSquare,
  "major-gifts": Target,
  giving: Banknote,
  "log-gift": Plus,
  campaigns: Flag,
  mailings: Mail,
  reports: ChartColumn,
  connections: Link2,
  settings: Settings,
}
