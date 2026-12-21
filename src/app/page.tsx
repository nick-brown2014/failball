import Navigation from "@/components/Navigation";
import AuthForm from "@/components/AuthForm";

export default function Home() {
  return (
    <div className="font-sans min-h-screen w-full max-w-screen">
      <Navigation />
      <main className="mx-auto max-w-5xl px-4 py-5 sm:py-8">
        <div className="ui-card bg-ink px-5 py-8 text-center text-surface sm:px-12 sm:py-14">
          <p className="mb-2 text-xs font-bold tracking-[0.18em] text-primary uppercase">The Sunday Blooper Reel</p>
          <h1 className="mx-auto max-w-3xl text-3xl font-extrabold sm:text-5xl">
          A Fantasy Football Game for Failures by Failures!
          </h1>
        </div>

        <div className="flex items-center justify-center py-8">
          <AuthForm />
        </div>

        <div className="ui-card mx-auto flex max-w-3xl flex-col gap-2 p-5 sm:p-8">
          <h2 className='lg:text-2xl text-xl font-bold tracking-tight mb-4'>How do you play Fantasy Failball?</h2>
          <p className='lg:text-lg'>
            For people who have played season-long fantasy football before, Failball is very similar.
            You draft a team, set a line-up each week, and compete against other members of your league for glory, fun, money, the desperate hope that your college friends will stay in touch... you name it.
            <br></br>
            <br></br>
            The only difference is that in Failball, everything is different! Down is up! Black is white! Cats are dogs!
            More specifically, <span className='font-semibold tracking-tight'>in Fantasy Failball you get more points the worse your players perform</span>.
            Fumbles, interceptions, sacks, receivers that drop the ball, running backs that go backwards, that's what you're looking for in Failball.
            <br></br>
            <br></br>
            Peak Jameis Winston throwing his fifth interception? Yes, please.
            <br></br>
            Dameon Pierce running 20 times for 15 yards and a fumble? Chef's kiss.
            <br></br>
            Jerry Jeudy drops two balls in the same game? Failball gold.
            <br></br>
            <br></br>
            We aren't here to root for failure, but rather to celebrate it's inevitability.
            It's a part of life, and like it or not it is sometimes a part of what our favorite teams do on any given sunday.
            So join us in accepting the ridiculous, chaotic joy of failure that is Fantasy Failball!
            <br></br>
            <br></br>
            For a full breakdown of the scoring system, check out our <a className="font-semibold text-link underline" href='/rules'>rules page</a>.
          </p>
        </div>
      </main>
    </div>
  );
}
