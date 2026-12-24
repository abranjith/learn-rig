import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, ChangeGroup, ChangeItem, ChangeList } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const meta = {
  title: "Patterns/Change list",
  component: ChangeList,
  args: { label: "Changes by chapter", children: null },
} satisfies Meta<typeof ChangeList>;
export default meta;
type Story = StoryObj<typeof meta>;

function UpdateList({ label = "Changes by chapter" }: { label?: string }) {
  return (
    <ChangeList label={label}>
      <ChangeGroup
        title="Soil"
        status={{ tone: "new", label: "New" }}
        count="2 topics"
        summary="What plants take from the ground."
        defaultOpen
      >
        <ChangeItem
          title="Compost"
          status={{ tone: "new", label: "New" }}
          detail="Overview · 2 sources"
        >
          <Button variant="ghost" size="sm" aria-label="Remove Compost from these changes">
            Remove
          </Button>
        </ChangeItem>
        <ChangeItem
          title="Watering"
          status={{ tone: "moved", label: "Moved" }}
          detail="From Pots"
        />
      </ChangeGroup>
      <ChangeGroup title="Pots" count="4 topics" defaultOpen>
        <ChangeItem
          title="Choosing a pot"
          status={{ tone: "deeper", label: "Deeper" }}
          detail="Adds Working knowledge"
        />
        <ChangeItem
          title="Drainage"
          status={{ tone: "renamed", label: "Renamed" }}
          detail='Was "Holes"'
        />
        <ChangeItem
          title="Repotting"
          status={{ tone: "changed", label: "Changed" }}
          detail="Now builds on Drainage"
        />
        <ChangeItem title="Glazes" status={{ tone: "removed", label: "Removed" }} />
      </ChangeGroup>
      <ChangeGroup title="Seeds" count="1 topic">
        <ChangeItem title="Sowing" status={{ tone: "new", label: "New" }} />
      </ChangeGroup>
    </ChangeList>
  );
}

function PreviewList() {
  return (
    <ChangeList label="Lessons to rewrite">
      <ChangeGroup title="Networks" count="2 lessons" defaultOpen>
        <ChangeItem title="Overview" />
        <ChangeItem
          title="Working knowledge"
          detail="Checked by a person. It will need checking again."
        />
      </ChangeGroup>
    </ChangeList>
  );
}

const long =
  "Everything a careful gardener needs to know about preparing, feeding and resting soil throughthewholeyearwithoutanybreaksinthistitle";

export const Update: Story = { render: () => <UpdateList /> };
export const RefreshPreview: Story = { render: () => <PreviewList /> };
export const LongNames: Story = {
  render: () => (
    <div className="max-w-xs">
      <ChangeList label="Changes by chapter">
        <ChangeGroup
          title={long}
          status={{ tone: "renamed", label: "Renamed" }}
          count="12 topics"
          defaultOpen
        >
          <ChangeItem title={long} status={{ tone: "new", label: "New" }} detail={long} />
        </ChangeGroup>
      </ChangeList>
    </div>
  ),
};
export const Themes = themesStory(() => (
  <div className="space-y-4">
    <UpdateList />
    <PreviewList />
  </div>
));
