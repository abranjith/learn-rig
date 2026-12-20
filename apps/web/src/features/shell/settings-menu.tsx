import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  IconButton,
  isThemePreference,
} from "@learn-rig/ui";
import { Link } from "react-router";
import { usePatchSettings, useSettings, useSettingsValue } from "../../api/queries.js";
import { shellCopy } from "../../copy/shell.js";
import * as paths from "../../routes/paths.js";

const THEMES = [
  { value: "light", label: shellCopy.paper, icon: "theme-light" },
  { value: "dark", label: shellCopy.graphite, icon: "theme-dark" },
  { value: "system", label: shellCopy.matchMyComputer, icon: "theme-system" },
] as const;

/**
 * Settings, Activity, What words mean and the theme. The Radix menu is reused because it already
 * gives roving focus, typeahead and radio items (spec TASK-005).
 */
export function SettingsMenu() {
  const settings = useSettingsValue(useSettings().data);
  const patch = usePatchSettings();
  const theme = settings && isThemePreference(settings.theme) ? settings.theme : "system";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton icon="menu" label={shellCopy.settingsAndMore} tooltip={false} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem asChild>
          <Link to={paths.settings()}>
            <Icon name="settings" size="sm" />
            {shellCopy.settings}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to={paths.activity()}>
            <Icon name="jobs" size="sm" />
            {shellCopy.activity}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to={paths.words()}>
            <Icon name="word" size="sm" />
            {shellCopy.words}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{shellCopy.theme}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => patch.mutate({ theme: value })}
        >
          {THEMES.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              <Icon name={option.icon} size="sm" />
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
