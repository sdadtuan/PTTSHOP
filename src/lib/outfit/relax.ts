export type RelaxPass = {
  relaxations: string[];
  useSplit: boolean;
  useColorPrefs: boolean;
  useStyle: boolean;
  useBudget: boolean;
};

export function relaxPasses(input: { colorPrefs: string[]; styleTags: string[] }): RelaxPass[] {
  const passes: RelaxPass[] = [
    { relaxations: [], useSplit: true, useColorPrefs: true, useStyle: true, useBudget: true },
    { relaxations: ["BUDGET_REDISTRIBUTE"], useSplit: false, useColorPrefs: true, useStyle: true, useBudget: true },
  ];
  if (input.colorPrefs.length > 0) {
    passes.push({ relaxations: ["BUDGET_REDISTRIBUTE", "COLOR_PREFS"], useSplit: false, useColorPrefs: false, useStyle: true, useBudget: true });
  }
  if (input.styleTags.length > 0) {
    passes.push({
      relaxations: input.colorPrefs.length > 0
        ? ["BUDGET_REDISTRIBUTE", "COLOR_PREFS", "STYLE_TAGS"]
        : ["BUDGET_REDISTRIBUTE", "STYLE_TAGS"],
      useSplit: false,
      useColorPrefs: false,
      useStyle: false,
      useBudget: true,
    });
  }
  passes.push({
    relaxations: passes[passes.length - 1].relaxations,
    useSplit: false,
    useColorPrefs: false,
    useStyle: false,
    useBudget: false,
  });
  return passes;
}
