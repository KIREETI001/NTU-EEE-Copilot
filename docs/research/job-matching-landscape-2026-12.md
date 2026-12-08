# Job matching for NTU EEE grads: who already does it, and the gap (Dec 2026)

Confidence tags: [Certain] = checked a primary source, [Likely] = strong inference, [Guessing] = gap-fill.

## Existing tools

| Tool | What it does | Uses courses / transcript? | Where it falls short |
|---|---|---|---|
| MyCareersFuture (WSG/GovTech) | National job board, AI skills-based matching, recommends roles you did not search for. [Certain] ([tech.gov.sg](https://www.tech.gov.sg/technews/how-technology-supports-individuals-in-charting-their-careers/), [llms.txt](https://www.mycareersfuture.gov.sg/llms.txt)) | Profile skills + qualifications, not module-level. [Likely] | Matching is opaque. Its per-job skill tags are noisy (a real power-electronics ad is tagged "Boost C++"). [Certain, from the live API] Keyword search is literal: "fresh graduate electrical engineer" returns 0 results. [Certain] Outside review calls it mostly rule-based with little personalisation. [Likely] ([SMU ILP report](https://academy.smu.edu.sg/sites/academy.smu.edu.sg/files/2026-07/ILP%20Group%204%20SkillBridge%20Report.pdf)) |
| Career Kaki (GovTech) | AI career guide: recommends SkillsFuture courses and matches profiles to MCF vacancies. [Certain] ([tech.gov.sg](https://www.tech.gov.sg/products-and-services/for-citizens/employment/career-kaki/)) | Profile and skills. Module-level use not stated. [Guessing] | Generic across all workers. Knows nothing about NTU EEE tracks. [Likely] |
| SkillsFuture Skills Passport | Singpass profile pulling CPF job history, MOE qualifications and SSG training, with an Insights tab. [Likely] ([secondary source](https://verticalinstitute.com/blog/skillsfuture-skills-passport/)) | Degree level, not modules. [Likely] | Records that you have a BEng, not what you can actually do. |
| NTU CareerAxis (CAO) | Career portal: job alerts and recommendations, coaching bookings, events. [Certain] ([NTU](https://www.ntu.edu.sg/education/career-guidance-industry-collaborations/for-students/career-coaching---consultation/one-stop-career-portal)) | Not stated. [Guessing: no] | Job board, not an evidence engine. |
| TP Skills Transcript | Polytechnic transcript aligned to the SSG skills taxonomy, issued from 2026. [Certain] ([TP](https://www.tp.edu.sg/about-tp/media-centre/press-release/temasek-polytechnic-pioneers-skills-transcript-for-students-to-enhance-their-employment.html)) | Yes, institution-issued. | TP only. Shows that module-to-skill mapping is the direction things are going. NTU has nothing similar published. [Likely] |
| LinkedIn / Jobstreet / Glints | Big boards with "skills match" percentages from your self-listed skills. [Likely] | No. | Self-declared skills. Fresh grads list the same 10 buzzwords. |
| NodeFlair | Tech job board plus salary data, SWE-centric. [Certain] ([NodeFlair](https://webflow.nodeflair.com/blog/nodeflair-jobs-a-techies-paradise-for-job-hunting)) | No. | Thin on hardware, power and semiconductor roles. |
| Jobscan / Teal | Resume-vs-JD keyword match score and resume tailoring. [Certain] ([Jobscan vs Teal](https://jobscan.co/blog/jobscan-vs-teal/)) | No. | Paid and keyword-only. Doesn't find jobs or say where a skill came from. |

## Verdict

- Stop building **a job board or a generic AI matcher**. MCF, Career Kaki and Skills Passport are free and national, and they have Singpass-verified data. You won't beat them on coverage. [Certain]
- **The gap:** nobody turns *the specific NTU EEE courses you passed* into evidence against *a specific live posting*: "this ad wants power electronics, and you have it from EE4532", "this ad wants EMC, and EE3101 teaches it". MCF matches at degree and profile level, and its tags are too noisy to trust. [Likely]
- **Who uses it:** EEE final-years and fresh grads, which is you now. The same engine run in reverse ("which electives close the gaps for the jobs I want") serves undergrads choosing a specialization, the original Copilot audience. [Likely]
- **Risk:** if the skills map is wrong, the tool is confidently wrong. On 2026-12-08, 65 of the 69 mapped courses were checked against NTU's official Content of Courses pages, and 15 mappings were corrected (for example, EE3101 is electromagnetics, not RF; EE4228 is ML plus computer vision). The skill labels are still our reading, so the map stays `unverified` until it is aligned to SSG TSC codes. [Certain]
