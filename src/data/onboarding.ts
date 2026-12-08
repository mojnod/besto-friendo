export const ONBOARDING_KEY = "besto:onboarding:v1";
export const ONBOARDING_PREFERENCES_KEY = "besto:onboarding-preferences:v1";

export type OnboardingPreferences = {
  goals: string[];
  favoriteIds: number[];
};

export const defaultOnboardingPreferences: OnboardingPreferences = {
  goals: ["Track anime & manga", "Find my next anime"],
  favoriteIds: [],
};
