import type { Meta, StoryObj } from "@storybook/react-vite";
import { type RubricDimension, RubricScore } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const SECTIONS = { layout: "Network layout", routing: "Routing", failure: "Failure modes" };

const PASS: readonly RubricDimension[] = [
  {
    id: "isolation",
    label: "Isolation",
    score: 3,
    maxScore: 3,
    properties: [
      {
        id: "private-tiers",
        text: "Application and database tiers sit in private subnets.",
        points: 2,
        met: true,
        evidence: [{ section: "layout", quote: "servers and the database in private subnets" }],
      },
      {
        id: "public-lb",
        text: "Only the load balancer sits in public subnets.",
        points: 1,
        met: true,
        evidence: [{ section: "layout", quote: "the load balancer is the only public piece" }],
      },
    ],
  },
  {
    id: "resilience",
    label: "Resilience",
    score: 2,
    maxScore: 2,
    properties: [
      {
        id: "two-zones",
        text: "Every tier spans at least two Availability Zones.",
        points: 2,
        met: true,
        evidence: [{ section: "failure", quote: "each tier runs in two zones" }],
      },
    ],
  },
  {
    id: "routing",
    label: "Routing",
    score: 0,
    maxScore: 1,
    properties: [
      {
        id: "egress",
        text: "Private tiers have a deliberate path for outbound updates.",
        points: 1,
        met: false,
      },
    ],
  },
];

const HIDDEN: readonly RubricDimension[] = PASS.map((dimension) => ({
  ...dimension,
  properties: dimension.properties.map((property) =>
    property.met ? property : { ...property, text: null },
  ),
}));

const FAIL: readonly RubricDimension[] = PASS.map((dimension) => ({
  ...dimension,
  score: dimension.id === "isolation" ? 2 : 0,
  properties: dimension.properties.map((property) => ({
    ...property,
    met: property.id === "private-tiers",
    evidence: property.id === "private-tiers" ? property.evidence : [],
  })),
}));

const ROUND_TWO: readonly RubricDimension[] = PASS.map((dimension) => ({
  ...dimension,
  score: dimension.maxScore,
  properties: dimension.properties.map((property) =>
    property.id === "egress"
      ? {
          ...property,
          met: true,
          evidence: [{ followUp: 1, quote: "a NAT gateway in each zone for updates" }],
        }
      : { ...property, carried: true },
  ),
}));

const LONG_QUOTE: readonly RubricDimension[] = [
  {
    id: "isolation",
    label: "Isolation",
    score: 2,
    maxScore: 2,
    properties: [
      {
        id: "private-tiers",
        text: "Application and database tiers sit in private subnets.",
        points: 2,
        met: true,
        evidence: [
          {
            section: "layout",
            quote:
              "The application servers live in two private subnets, one per zone, and the database sits in its own pair of private subnets with a security group that only accepts connections from the application tier's security group, so nothing on the internet can reach either tier directly.",
          },
        ],
      },
    ],
  },
];

const SIX: readonly RubricDimension[] = Array.from({ length: 6 }, (_, index) => ({
  id: `d${index + 1}`,
  label: `Dimension ${index + 1}`,
  score: index % 3 === 0 ? 0 : 2,
  maxScore: 2,
  properties: [
    { id: `p${index + 1}`, text: `Property ${index + 1}.`, points: 2, met: index % 3 !== 0 },
  ],
}));

const meta = {
  title: "Patterns/RubricScore",
  component: RubricScore,
  args: {
    dimensions: PASS,
    score: 5,
    maxScore: 6,
    passPoints: 4,
    passed: true,
    sectionLabels: SECTIONS,
  },
} satisfies Meta<typeof RubricScore>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Passed: Story = {};
export const NotPassed: Story = { args: { dimensions: FAIL, score: 2, passed: false } };
export const RoundTwo: Story = { args: { dimensions: ROUND_TWO, score: 6 } };
export const HiddenMissed: Story = { args: { dimensions: HIDDEN } };
export const LongQuote: Story = {
  args: { dimensions: LONG_QUOTE, score: 2, maxScore: 2, passPoints: 2 },
};
export const SixDimensions: Story = {
  args: { dimensions: SIX, score: 8, maxScore: 12, passPoints: 8 },
};
export const Themes = themesStory(() => (
  <RubricScore
    dimensions={HIDDEN}
    score={5}
    maxScore={6}
    passPoints={4}
    passed
    sectionLabels={SECTIONS}
  />
));
