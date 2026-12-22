import { useState } from "react";
import { AddResume } from "@/components/add-resume";
import { Mono, Section } from "@/components/layouts/page";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";

/** Step three: more CVs, each with the job titles it is for. */
export function OtherCvs({ onNext }: { onNext: () => void }) {
  const [added, setAdded] = useState<{ fileName: string; titles: string[] }[]>([]);
  return (
    <>
      <Section title="Add a CV">
        {added.length > 0 && (
          <ul aria-label="Added CVs" className="border-border [&>*]:border-border [&>*]:border-b">
            {added.map(({ fileName, titles }) => (
              <li key={`${fileName}-${titles.join()}`} className="grid gap-0.5 py-2">
                <Mono>
                  <Bdi>{fileName}</Bdi>
                </Mono>
                <span className="text-muted-foreground text-sm">
                  Sent for <Bdi>{titles.join(", ")}</Bdi>
                </span>
              </li>
            ))}
          </ul>
        )}
        <AddResume onAdded={(fileName, titles) => setAdded((before) => [...before, { fileName, titles }])} />
      </Section>
      <div className="flex justify-end">
        <Button onClick={onNext}>Next: choose your job sites</Button>
      </div>
    </>
  );
}
