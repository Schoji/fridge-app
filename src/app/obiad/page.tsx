import ComingSoon from "../coming-soon";

export const metadata = { title: "Mój obiad · Lodówka" };

export default function Page() {
  return (
    <ComingSoon
      icon="🍝"
      title="Mój obiad"
      text="Pomysły na obiad z tego, co masz w lodówce."
    />
  );
}
