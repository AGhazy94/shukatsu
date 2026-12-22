import { PROFILE_SECTIONS } from "@shukatsu/shared/domain";
import { Dateline, PageHead, Sheet } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { LoadingBlock } from "@/components/ui/skeleton";
import { useProfile } from "../api/profile";
import { ContactSection, PersonalSection } from "./identity-sections";
import { ReferencesSection } from "./references-section";
import { SkillsSection } from "./skills-section";
import { WorkHistorySection } from "./work-history-section";
import { AvailabilitySection, FormHabitsSection, WorkRightsSection } from "./work-sections";

export function ProfilePage() {
  const profile = useProfile();
  const confirmed = profile.data
    ? PROFILE_SECTIONS.filter((section) => profile.data.reviewed[section].state === "confirmed").length
    : null;
  return (
    <>
      <PageHead title="Profile">
        <p>
          What your AI types into application forms. It never guesses: what is missing here, it asks you. Change
          anything here or in a chat with your AI.
        </p>
        {confirmed !== null && (
          <Dateline>
            {confirmed} of {PROFILE_SECTIONS.length} sections confirmed
          </Dateline>
        )}
      </PageHead>
      <Sheet>
        {profile.isPending ? (
          <LoadingBlock label="Loading your profile" rows={4} />
        ) : profile.isError ? (
          <Alert tone="error">Your profile could not be loaded. Reload the page to try again.</Alert>
        ) : (
          <>
            <ContactSection profile={profile.data} />
            <PersonalSection profile={profile.data} />
            <WorkRightsSection profile={profile.data} />
            <AvailabilitySection profile={profile.data} />
            <SkillsSection profile={profile.data} />
            <WorkHistorySection profile={profile.data} />
            <FormHabitsSection profile={profile.data} />
            <ReferencesSection profile={profile.data} />
          </>
        )}
      </Sheet>
    </>
  );
}
