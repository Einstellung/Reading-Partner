// The pack's own settings, written by the packer as JSON into the page.

export interface PackConfig {
  title: string;
  scenario: string;
  sides: { label: string; note: string }[];
}
