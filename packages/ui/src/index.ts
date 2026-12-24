// Tokens

export { AppendixSection } from "./components/appendix-section.tsx";
// Components
export { Badge, type BadgeTone, badgeVariants } from "./components/badge.tsx";
export {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "./components/breadcrumb.tsx";
export { Button, buttonVariants } from "./components/button.tsx";
export {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./components/card.tsx";
export { Checkbox } from "./components/checkbox.tsx";
export { ChoiceCard, type ChoiceCardProps } from "./components/choice-card.tsx";
export { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./components/collapsible.tsx";
export {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "./components/command.tsx";
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "./components/dialog.tsx";
export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./components/dropdown-menu.tsx";
export { FilterChips, type FilterChipsProps } from "./components/filter-chips.tsx";
export { IconButton, type IconButtonProps } from "./components/icon-button.tsx";
export { Input } from "./components/input.tsx";
export { Kbd, KbdGroup } from "./components/kbd.tsx";
export { Label } from "./components/label.tsx";
export {
  ModalDialog,
  type ModalDialogProps,
  supportsModalDialog,
} from "./components/modal-dialog.tsx";
export {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "./components/popover.tsx";
export { Progress } from "./components/progress.tsx";
export { RadioGroup, RadioGroupItem } from "./components/radio-group.tsx";
export { ScrollArea, ScrollBar } from "./components/scroll-area.tsx";
export { SearchField, type SearchFieldProps } from "./components/search-field.tsx";
export { SegmentedControl, type SegmentedControlProps } from "./components/segmented-control.tsx";
export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "./components/select.tsx";
export { Separator } from "./components/separator.tsx";
export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./components/sheet.tsx";
export { Skeleton } from "./components/skeleton.tsx";
export { Switch } from "./components/switch.tsx";
export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants } from "./components/tabs.tsx";
export { Textarea } from "./components/textarea.tsx";
export { Toggle, toggleVariants } from "./components/toggle.tsx";
export { ToggleGroup, ToggleGroupItem } from "./components/toggle-group.tsx";
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./components/tooltip.tsx";
export {
  Heading,
  type HeadingLevel,
  type HeadingProps,
  Highlight,
  headingVariants,
  Prose,
  type ProseProps,
  Text,
  type TextProps,
  textVariants,
} from "./components/typography.tsx";
// Icons
export { ICON_SIZES, Icon, type IconProps, type IconSize } from "./icons/icon.tsx";
export {
  IconSetProvider,
  type IconSetProviderProps,
  useIconSet,
} from "./icons/icon-set-provider.tsx";
export {
  DEFAULT_ICON_SET,
  ICON_NAMES,
  type IconComponent,
  type IconName,
  type IconSet,
} from "./icons/registry.ts";
// Utilities
export { ANIMATIONS, cn } from "./lib/cn.ts";
// Patterns
export {
  type Beat,
  type BeatMode,
  BeatStepper,
  type BeatStepperLabels,
  type BeatStepperProps,
  DEFAULT_BEAT_STEPPER_LABELS,
} from "./patterns/beat-stepper.tsx";
export {
  BuildIndicator,
  type BuildIndicatorProps,
  type BuildIndicatorState,
} from "./patterns/build-indicator.tsx";
export {
  BUILD_STATE_STYLE,
  type BuildRunState,
  BuildStateBadge,
  BuildStatus,
  type BuildStatusLabels,
  type BuildStatusProps,
  DEFAULT_BUILD_STATUS_LABELS,
} from "./patterns/build-status.tsx";
export * from "./patterns/change-list.tsx";
export {
  DepthSwitcher,
  type DepthSwitcherLinkProps,
  type DepthSwitcherOption,
  type DepthSwitcherProps,
} from "./patterns/depth-switcher.tsx";
export { type DiffFile, DiffView } from "./patterns/diff-view.tsx";
export * from "./patterns/flow-map.tsx";
export {
  DEFAULT_FOLLOW_UP_LABELS,
  type FollowUpOption,
  FollowUpQuestion,
  type FollowUpQuestionLabels,
  type FollowUpQuestionProps,
  type FollowUpStatus,
} from "./patterns/follow-up-question.tsx";
export {
  ComboMeter,
  type ComboMeterLabels,
  type ComboMeterProps,
  clampMultiplier,
  DEFAULT_COMBO_LABELS,
  DEFAULT_QUEST_LABELS,
  DEFAULT_STREAK_LABELS,
  DEFAULT_XP_LABELS,
  type Quest,
  QuestList,
  type QuestListLabels,
  type QuestListProps,
  StreakBadge,
  type StreakBadgeLabels,
  type StreakBadgeProps,
  XpCounter,
  type XpCounterLabels,
  type XpCounterProps,
} from "./patterns/game.tsx";
export {
  DEFAULT_HUNCH_LABELS,
  HunchPrompt,
  type HunchPromptLabels,
  type HunchPromptProps,
} from "./patterns/hunch-prompt.tsx";
export {
  DEFAULT_JOB_STATUS_LABELS,
  formatDuration,
  formatRelative,
  JOB_STATUS_STYLE,
  type JobDecision,
  type JobRunStatus,
  JobStatus,
  type JobStatusLabels,
  type JobStatusProps,
} from "./patterns/job-status.tsx";
export {
  LessonStepper,
  type LessonStepperProps,
  type LessonStepperStage,
} from "./patterns/lesson-stepper.tsx";
export {
  Analogy,
  type AnalogyProps,
  Bridge,
  type BridgeProps,
  Callout,
  type CalloutProps,
  type CalloutType,
  DEFAULT_CALLOUT_TITLES,
  DEFAULT_MAPPING_LABELS,
  type FalseFriend,
  type MappingLabels,
  type MappingRow,
} from "./patterns/mapping-callout.tsx";
export {
  CodexCard,
  type CodexCardLabels,
  type CodexCardProps,
  type CodexTier,
  DEFAULT_CODEX_LABELS,
  DEFAULT_MASTERY_LABELS,
  MasteryBadge,
  type MasteryBadgeProps,
} from "./patterns/mastery.tsx";
export { MentorMessage, type MentorMessageProps } from "./patterns/mentor-message.tsx";
export { NextTopicCard, type NextTopicCardProps } from "./patterns/next-topic-card.tsx";
export * from "./patterns/rank-character.tsx";
export * from "./patterns/rank-ladder.tsx";
export {
  type ReportFeedback,
  ReportIssueDialog,
  type ReportIssueDialogProps,
  type ReportReason,
} from "./patterns/report-issue-dialog.tsx";
export {
  DEFAULT_RUBRIC_LABELS,
  type RubricDimension,
  type RubricEvidence,
  type RubricProperty,
  RubricScore,
  type RubricScoreLabels,
  type RubricScoreProps,
} from "./patterns/rubric-score.tsx";
export {
  Scoreboard,
  type ScoreboardItem,
  type ScoreboardProps,
} from "./patterns/scoreboard.tsx";
export { SearchRow, type SearchRowProps } from "./patterns/search-row.tsx";
export { Snippet, type SnippetProps } from "./patterns/snippet.tsx";
export {
  DEFAULT_SOURCE_POPOVER_LABELS,
  type NumberedSourceEntry,
  SourceList,
  type SourceListLabels,
  SourcePopover,
  type SourcePopoverLabels,
  type SourcePopoverProps,
  supportsAnchoredPopover,
} from "./patterns/source-popover.tsx";
export {
  CitationMarker,
  type CitationMarkerLabels,
  type CitationMarkerProps,
  DEFAULT_CITATION_LABELS,
  DEFAULT_SOURCES_LABELS,
  type SourceEntry,
  type SourceKind,
  SourcesPanel,
  type SourcesPanelLabels,
  type SourcesPanelProps,
  safeHttpsUrl,
} from "./patterns/sources-panel.tsx";
export * from "./patterns/stage-list.tsx";
export * from "./patterns/streak-week.tsx";
export { TaskProgressList, type TaskProgressRow } from "./patterns/task-list.tsx";
export { TOAST_HOTKEY, Toast, type ToastProps } from "./patterns/toast.tsx";
export * from "./patterns/xp-ring.tsx";
export { ACCENT_SUBTLE_MIX, type ResolvedAccent, resolveAccent } from "./theme/accent.ts";
export { AccentScope, type AccentScopeProps } from "./theme/accent-scope.tsx";
export {
  type MermaidThemeConfig,
  mermaidThemeVariables,
  type XtermTheme,
  xtermTheme,
} from "./theme/adapters.ts";
export {
  ThemeProvider,
  type ThemeProviderProps,
  type ThemeState,
  useTheme,
  useThemeTokens,
} from "./theme/provider.tsx";
export {
  applyThemeAttributes,
  getThemeTokens,
  PREFERS_DARK_QUERY,
  REDUCED_MOTION_QUERY,
  subscribeThemeTokens,
  type ThemeAttributes,
  type ThemeTokens,
  ThemeTokensError,
} from "./theme/runtime.ts";
// Themes
export {
  isThemeId,
  isThemePreference,
  resolveThemePreference,
  THEME_IDS,
  THEME_PREFERENCES,
  THEMES,
  type ThemeId,
  type ThemePreference,
  type ThemeSpec,
} from "./themes/registry.ts";
export { type ContrastFailure, checkContrastPairs, contrastRatio } from "./tokens/contrast.ts";
export {
  COLLECTION_TIERS,
  COLOR_TOKEN_NAMES,
  COLOR_TOKENS,
  CONTRAST_PAIRS,
  type CollectionTier,
  type ColorTokenName,
  type ColorTokenSpec,
  type ContrastPair,
  HIGHLIGHT_TONES,
  type HighlightTone,
  MASTERY_STATES,
  type MasteryState,
  SCALAR_TOKEN_NAMES,
  SCALAR_TOKENS,
  type ScalarTokenName,
  tokenVar,
} from "./tokens/registry.ts";
