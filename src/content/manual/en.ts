import type { Manual } from "./types";

/** The back-office user guide in English (translated from th.ts; same sections, ids and pages). */
export const manual: Manual = {
  title: "Back-office user guide",
  description:
    "How to use each menu, the jobs to do every day, and common questions. Pages you can't open yet are marked; if you need one, ask the owner for the permission.",
  search: "Search the guide, e.g. deposit, withdraw, block",
  noResults: "Nothing matches that search. Try another word.",
  contents: "Contents",
  open: "Open this page",
  noAccess: "You can't open this page yet",
  mineOnly: "Only pages I can open",
  steps: "Steps",
  careful: "Watch out",

  start: {
    id: "start",
    title: "Getting started",
    items: [
      {
        title: "Signing in for the first time",
        text: "Sign in with the username and temporary password the owner gave you. You are taken to Account security to set your own password first (at least 6 characters, with both letters and numbers). If the site requires 2-step sign-in for all staff, the other menus stay closed until you have set it up.",
      },
      {
        title: "2-step sign-in",
        text: "Install a code app such as Google Authenticator on your phone, scan the QR code on Account security, and enter the 6-digit code from the app. From then on, every sign-in also asks for a code from the app. Never let anyone else use your phone or your codes.",
      },
      {
        title: "The main screen",
        text: "The left menu is grouped: tap a group's name to open its pages. A yellow number is how many jobs are waiting. The top bar has View site (the member site), the language switcher, and your account menu (Profile, Account security, Log out).",
      },
      {
        title: "Staff permissions",
        text: "Everyone sees only the menus their role allows. If you open a page you can't use, the page says which permission it needs: ask the owner or the person who manages staff.",
      },
      {
        title: "Dollars and credits",
        text: "Every amount in the back office is in dollars ($), shown and typed, except a member's credit adjustments, which are typed and shown in credits with the dollars beside them. The member site shows balances in credits. By default $1 = 10 credits: a $10 deposit gives 100 credits, and 1,000 credits withdraw as $100 (the owner sets the rate in NEXT_PUBLIC_CREDITS_PER_DOLLAR, the same on both sites). AMB's providers play the site's credits as they are; for Pussy888 and 918Kiss, 10 site credits are 1 credit in the game. Providers' bet limits are entered in credits.",
      },
      {
        title: "Times",
        text: "Every date and time in the back office, in its reports and in the jobs it runs by itself (cashback, referral commission) is Cambodia time, the same as Thailand's (UTC+7). A day runs from 00:00 to 23:59.",
      },
      {
        title: "Everything is recorded",
        text: "Everything that touches money or settings (approving, rejecting, adjusting balances, editing members, changing settings) is recorded in the Activity log with the staff member's name, the time and the device used. Only ever work on your own account, and log out on shared computers.",
      },
    ],
  },

  daily: {
    id: "daily",
    title: "Every day",
    intro: "A checklist for your shift: go round it in this order all day.",
    steps: [
      "Open the Overview (the home page): look at “Jobs to do now”.",
      "Deposits, the “To check” tab: check the deposits waiting, then approve them or close them with a reason. The number on the menu is how many aren't finished.",
      "Withdrawals, the “To pay” tab: pay or refuse every withdrawal waiting. The number on the menu is how many aren't finished.",
      "When a deposit or withdrawal comes in, an alert shows at the top right of every page, with a sound (deposits and withdrawals sound different). Press its button, such as “Check it” or “Pay it”, to open it at once; the alert goes by itself once the item is handled. Turn the sound off, turn on desktop notifications, or press “Try an alert” from the bell button at the top.",
      "Game providers: look at game amounts not fully taken back (the number on the Game providers menu) and follow up with the member.",
      "Every Monday after 06:00: open Promotion reports › Weekly cashback and check last week's cashback was paid. If customers lost but nothing is listed, tell the system admin. Never add the credit by hand.",
      "Before handing over your shift: compare the balances under Site bank accounts with the banking apps. If they don't match, tell your supervisor.",
    ],
  },

  groups: [
    {
      id: "dashboard",
      title: "Overview",
      pages: [
        {
          id: "dash-overview",
          href: "/",
          title: "Full overview (where you land after signing in)",
          what: "Everything important on one page: the jobs to do now (deposits to check, withdrawals to pay, game amounts not fully taken back, tournament prizes to pay), deposits, withdrawals and profit, the money in the site's bank accounts, summaries of the payment gateways, point activities and the tournament, and the latest deposits, withdrawals and staff top-ups. Everyone sees only the parts their permissions allow; if you can't see the overview, signing in opens the first menu page you can use instead.",
          steps: [
            "Start your shift at “Jobs to do now”: a yellow box has work waiting. Press it to go and do it on that page.",
            "Choose a period at the top to see another day's figures. The figures update by themselves every minute.",
            "Use the link at the end of each part to open its summary in full.",
            "Check the Pussy888 and 918Kiss cards: the agent's credit and today's money moved in and out. A card turns red when the agent's credit is below the line you set; top it up in the game's own back office before it runs out.",
          ],
        },
        {
          id: "dash-bank",
          href: "/dashboard/bank",
          title: "Bank accounts summary",
          what: "Money in and out on every channel over the period you choose: deposits, withdrawals, the net, the share of credit that went in automatically, jobs waiting, the deposit and withdrawal chart, deposit channels, game results, the cost of rewards, and the members who play the most.",
          steps: [
            "Choose a period at the top (Today, Yesterday, 7 days, 30 days, This month, Last month), or pick your own dates and press “Show this range”.",
            "Point at a chart to read each value, or press “View as table”.",
            "The figures update by themselves every minute while the page is open (the “Updates automatically” badge): no need to refresh.",
          ],
        },
        {
          id: "dash-gateway",
          href: "/dashboard/gateway",
          title: "Payment gateway summary",
          what: "KHQR deposits (zerogatepayKH): how many requests, how many were paid, a chart, and a breakdown by channel.",
        },
        {
          id: "dash-activities",
          href: "/dashboard/activities",
          title: "Point activities summary",
          what: "What members did with the lucky wheel, daily check-in, daily missions, the point shop and VIP levels: points given and spent, prize credit paid out, daily charts, and the latest wins.",
        },
        {
          id: "dash-tournament",
          href: "/dashboard/tournament",
          title: "Tournament summary",
          what: "This week's wager standings as they happen, settling finished weeks, and paying the prizes.",
          steps: [
            "When the week is over (from Monday 06:00), check last week's standings and press “Settle”. The places and their prizes are recorded, waiting to be paid.",
            "Check each place, then press “Pay prize” (the credit goes into the member's main balance with its turnover, playable at once) or “Don't pay” with a reason if you find play against the rules.",
          ],
          careful: [
            "Nothing is paid by itself: someone has to press pay.",
            "Paying a prize needs the permission to adjust member balances, and a prize can't be paid twice.",
          ],
        },
      ],
    },
    {
      id: "money",
      title: "Deposits, withdrawals and look-up",
      pages: [
        {
          id: "deposits",
          href: "/deposits",
          title: "Deposits",
          what: "Members' deposits on every channel in one table. Each row shows it all: the number, the status and how long it took, the channel and references, the payer, the account the money went into, the amount asked and what really came in, and the times. KHQR deposits zerogatepayKH confirms are credited by themselves without a check.",
          steps: [
            "The “To check” tab has the deposits waiting to be checked, whenever they came. The page opens on it while anything waits. The number on the “Deposits” menu is how many aren't finished: this tab's, with those “Not paid yet” that haven't run out of time (the customer hasn't paid yet). What is checked or closed no longer counts, and it updates by itself every 15 seconds.",
            "A deposit to check: open the ABA or Woori app (or zerogatepayKH's console) and check the money really arrived and matches to the cent. If it does, press “Approve”; if you can't find the money or the amount is different, press “Reject” with a reason (the member sees it).",
            "Money in without a deposit: check the amount, the payer and the account it came into. If it is a member's deposit, press “Match to a deposit” and choose it (the one the system thinks it is carries “Most likely”). If it isn't a deposit, or it was sent back, press “Close” with a reason.",
            "Search by deposit number, member name or phone, payer name or amount. A deposit number (pasted whole, with or without hyphens) is found in any period; anything else within the period chosen.",
            "Choose the period, the tab and how many rows “Per page” at the top. Press a number or the eye button to see the full record.",
          ],
          careful: [
            "Never approve a deposit from a slip alone: always see the money arrive in the banking app first.",
            "Approved money lands in the member's main balance at once and can be played straight away: nothing is moved into a game separately.",
            "A member with a red “Blocked” badge matches the blocklist: make sure before you do anything.",
            "A deposit that was already approved is only matched to money in later: it is never credited twice.",
            "A deposit marked “Held credit” came in while the customer was under a condition: the money is in, waiting for them to top it up on their home page.",
            "A deposit staff credited by hand from the member page shows the channel “Credited by staff”, the reference they typed under its amount, and who approved it; search by that reference finds it.",
            "A deposit that chose a promotion but got no bonus shows why under its amount: the credit was at the line when it arrived, a game's credit couldn't be checked then (a game didn't answer), or the deposit didn't meet the promotion's terms, with the promotion's reason. The customer is told too. If they should have had it, give it late on the member's page.",
            "A QR may ask a few cents less than the customer typed (to keep amounts unique): the credit is what was paid, but the promotion counts what they typed, so a deposit of exactly $2 still meets a $2 minimum.",
          ],
        },
        {
          id: "withdrawals",
          href: "/withdrawals",
          title: "Withdrawals",
          what: "Every member's withdrawal: the number, the status, the account to pay, how it was paid (a payment gateway or by hand), the amount asked and what was paid (the credits the member asked to withdraw show under the dollars to pay), and the times. Pay or refuse right from the row.",
          steps: [
            "The “To pay” tab has every withdrawal waiting; the page opens on it while anything waits. Check the name and number of the account to pay, the amount, and the member's history. The number on the “Withdrawals” menu is this tab's count, a payout still out at a payment gateway included; paid or refused ones no longer count.",
            "Choose how to pay: the “Send via …” button (followed by the payment gateway's name) sends real money to the member's account at once and can't be undone; or “Pay by hand”: transfer in the banking app, then enter the account you paid from, the reference number from the slip, and press “Record as paid”.",
            "If the withdrawal can't be paid (for example the account doesn't match, or you suspect fraud), press “Reject” with a reason. The money goes back into the member's wallet by itself.",
            "Search by withdrawal number, member name or phone, account number, reference or amount.",
          ],
          careful: [
            "A withdrawal paid by hand always needs the reference number. Once recorded it can't be changed.",
            "If sending through a payment gateway fails, check with the provider that the money hasn't left before you send again or pay by hand, so the member isn't paid twice.",
            "Full account numbers show only to staff who pay withdrawals.",
            "A customer with a withdrawal cap: the system cuts what is above the cap as they withdraw, and the row shows “Cut above cap”. The cut is not paid, and isn't given back even if you reject the withdrawal (rejecting returns only what they asked to withdraw).",
            "Members' withdrawals count in steps of $0.10 (1 credit), such as $7.10, so the cents always end in 0; what is under a step stays in the member's wallet. Pay the dollars in the row as they are, with no rounding of your own.",
          ],
        },
        {
          id: "lookup",
          href: "/lookup",
          title: "Look up a reference",
          what: "Paste a reference a member sends (members copy it from the history on the member site) to see whose entry it is, the amount and where it stands. It takes deposit and withdrawal numbers, game move numbers and payment gateway numbers.",
          steps: [
            "Paste the whole number into “Reference” and press “Search”; with or without dashes, it's found.",
            "Press the member or the entry in the results to open it in full, then answer the member from what you see.",
          ],
        },
      ],
    },
    {
      id: "members",
      title: "Members",
      pages: [
        {
          id: "members-list",
          href: "/members",
          title: "All members",
          what: "Find members and see their details: the main balance (played with), turnover still required, points, money history, points history, game play, and the game username.",
          steps: [
            "Search by phone, name or username, then press the name to open the member.",
            "“Adjust”: add or deduct a member's credit and points (step by step in the section Adding and deducting a member's credit and points, below). Every member's adjustments are together under Member reports › Credit adjustments and Points adjustments.",
            "“Edit details”: change the name, phone or bank account. A reason is always required. The birthday changes with “Edit birthday” (members enter theirs once).",
            "“Set password”: set a new site password for a member who forgot theirs.",
            "The games part: see the game username, bets waiting for a result, and the latest games. Members have no separate game account or password: the game system makes the player on their first game.",
            "Check a member's game play: in the games part press “Check play”, then pick the days (31 at most), a provider, or “Wins”, “Waiting” or “Refunded/voided”. Every transaction the game system took from or paid into the member's balance is listed, with the balance before and after; find one by its bet or round number. Press “Replay”, then “Open replay”, to see that round in the provider's own records.",
            "“Manage account”: suspend or reactivate, block, or close the account.",
            "“Add member”: sign up a customer who can't do it on the site. Enter the phone; a password is made for you (tick it for the customer to set their own after the first sign-in); add the bank account, the referrer and the source, then copy the message for the customer and send it by Telegram.",
            "Referrers: search with what the customer says, the phone (part of it will do), a name, an invite code or a member number. For a member without one, press “Add referrer” on their page: it can be set once, and commission starts with the first day not yet paid.",
            "Press “By referrer” to list only the friends one member brought in (level 1 or 2), and pick a source to list only the members from it.",
            "The credit guard on a member's page: the condition they are under, their held credit and their conditions so far. Press “Lift condition / top up held credit” with a reason to free them and put the held credit into their balance at once (the turnover left can be cleared too).",
          ],
          careful: [
            "Make sure it really is the member before you change their phone or bank account.",
            "Use “Close member account” instead of deleting: there must be no balance, no bets waiting for a result and nothing pending, and that phone and bank account can't sign up again.",
            "If you adjusted by mistake, adjust back with the opposite entry and a reason. Never fix it any other way.",
            "A replay can be asked of the game system only while the back office server's IP is on the agent's IP list there. If it says the IP is refused, have an administrator add the IP it names. Some providers have no replays: their rows show no button.",
          ],
        },
        {
          id: "member-adjust",
          href: null,
          title: "Adding and deducting a member's credit and points",
          what: "For when you have to add or take a member's credit, or add or take their points, yourself: a deposit that didn't arrive, making something up to a customer, or putting a mistake right. It is done on the member's page, in the “Adjust” box. Credit needs the permission to adjust member balances; points need the one to add or deduct member points.",
          steps: [
            "Open All members, find the customer by phone, name or username, and press the name to open their member page. Make sure it is the right person.",
            "In the “Adjust” box choose “Credit” or “Points”, then “Add” or “Deduct”.",
            "Money the customer sent that the system didn't credit: choose “Deposit (with promotion)”, enter what they sent, pick the account it came into and the promotion (or none), check the bonus, turnover and withdrawal cap shown under it, and enter the reference on the slip. A deposit is made and approved at once in your name (you need the deposit approval permission). If the promotion doesn't fit this customer, the reason shows and nothing is saved.",
            "Topping up with a promotion while the customer's credit is at the credit guard's line (set in Site settings, credit guard section): the confirmation shows a yellow warning box at the top, “This account still has” and the credit, then “so it won't get the bonus if you confirm. Do you want to confirm?”, and its bonus and turnover rows read 0.",
            "“Confirm” credits the deposit in full, without the bonus or any turnover; the deposit's note says the bonus was dropped at the line. “Cancel” saves nothing. If the customer wants the promotion, wait until their credit is under the line, then top up.",
            "Pussy888 / 918Kiss credit counts too, but the form only sees the credit in the account. If the system finds as it saves that the games' credit takes the customer to the line, nothing is saved yet: the confirmation opens again with the real figure (it says “Pussy888 / 918Kiss credit included”). If the games' credit can't be checked just then, the confirmation says so and asks first the same way.",
            "A promotion that takes one amount only (its minimum and most deposit the same, e.g. exactly 20 credits): with another amount, the line under the promotion says which amount it takes and the deposit can't be saved. Correct the amount or take no promotion.",
            "Money credited that didn't get its promotion (no promotion chosen by mistake, a bonus dropped, or credited with “Add” instead of “Deposit (with promotion)”): use the “Give a promotion late” box under “Adjust”: pick the deposit or top-up (last 7 days, no bonus yet) and the promotion, check the bonus, turnover and withdrawal cap, enter a reason and confirm. The bonus is given as if the promotion had been chosen at first. A top-up made with “Add” is taken off and made a deposit with the promotion in one step (choose the receiving account too): the customer's credit rises by the bonus only, and no points are given twice.",
            "Enter the amount. Credit is typed in credits, not dollars, to two decimals (a deposit, to 0.1 credit = 1 cent); under the field you see what it is in dollars ($1 = 10 credits). Points are whole numbers.",
            "Give a reason of at least 3 characters, such as a deposit that didn't arrive with the deposit's number. Only staff see it, never the customer.",
            "Check the summary under it: the balance before → after in credits with dollars, and the points the customer will earn, since credit added through the back office earns points like a deposit.",
            "Press “Save adjustment” (or “Save points”), check the details in the confirmation once more, and confirm.",
            "See the result: the message says what was adjusted. This member's history is under the credit adjustment and points history buttons on the member page; everyone's is under Member reports › Credit adjustments and Points adjustments, searchable by reference.",
            "The customer sees it in their history on the site, in Promos & activities with the By staff filter, with its reference, but never the reason.",
            "Taking credit off with “Deduct” to under the credit guard's line: the customer is off the promotion's condition as soon as it saves, the turnover left is cleared, and the condition history in the credit guard section says it ended under the line (Pussy888 / 918Kiss credit counts: if it keeps them at the line, they stay under the condition).",
          ],
          careful: [
            "Each amount must be between the smallest and largest set in Site settings: adding or deducting uses the adjustment limits, a deposit (with promotion) the deposit limits (a wrong amount is flagged under the field and can't be saved). Points: at most 1,000,000 at a time.",
            "You can deduct no more credit than the customer's main balance. Deduct more and the balance after shows red and the system won't save it. Credit left in Pussy888 / 918Kiss has to be moved out first.",
            "A customer under a credit guard condition: you can't add credit (the system won't save it) until they are free. If you really must, lift the condition on the member page first. Deducting works as usual.",
            "Adjusted by mistake: never fix it any other way. Make the opposite adjustment for the same amount, with a reason saying which one it corrects, quoting its reference.",
            "Never add credit in place of cashback or referral commission the system hasn't paid yet: it pays it later by itself and the customer would get it twice.",
            "If saving shows an error that the action can't be found, the page was left open from before the system was updated. Refresh the page and do it again.",
            "“Turnover still required” in the member details is the figure on record. A customer who played their credit under the line is already off the condition, but the figure is cleared at their next credit (a deposit, credit added or a bonus); until then it shows struck through with “Condition already over (credit under the line): cleared at the next transaction”, and they can deposit as usual. To clear it now, press “Lift condition / top up held credit” in the credit guard section and tick “Also clear the turnover left”.",
            "A promotion can be given late only to money untouched since it came in: no game played, no withdrawal, no move into Pussy888 / 918Kiss, no other money record, and the account's balance exactly what it was then. Anything else is still listed but can't be chosen, marked forfeited; the customer can take a promotion with their next deposit.",
          ],
        },
        {
          id: "blocklist",
          href: "/blocklist",
          title: "Blocked members",
          what: "Block a bank account, a phone number or a full name. Blocked details can't sign up, sign in or withdraw, and matching members are signed out at once. Names are compared without titles (Mr, Ms…), against both the member's name and their bank account name.",
          careful: ["Unblocking needs a reason, and can also affect other members with the same details."],
        },
        {
          id: "referrals",
          href: "/referrals",
          title: "Referrals",
          what: "Members who brought others to sign up, ordered by the commission they earned. Press a name to see their line (levels 1 and 2).",
        },
        {
          id: "cashback",
          href: null,
          title: "Cashback and referral commission",
          what: "Worked out and paid by the system itself: staff press nothing. The money goes into the customer's own wallets, not their main balance, and the customer claims it into the main balance on the site. All times are Cambodia time.",
          steps: [
            "Cashback: worked out once a week from the customer's net loss in the games, Monday 00:00 to Sunday 23:59. A week the customer won or broke even pays nothing.",
            "Paid every Monday at 06:00 into the customer's cashback wallet (the system waits 6 hours after the week ends, so Sunday's bets are all settled first).",
            "The rate: with “VIP levels” on (Point activities page), the rate of the customer's level; with them off, “Weekly net-loss cashback (%)” in Site settings. For example, a net loss of 1,000 credits at 5% pays back 50 credits.",
            "Referral commission: worked out once a day from the turnover of the friends the customer brought, levels 1 and 2, at the rates in Site settings. Paid at 06:00 the next day into the customer's referral wallet.",
            "Not claimed yet: nothing is lost and nothing expires. Each new payment adds to the same wallet, and one claim takes it all; at least 1 credit is needed. Claimed money is in the main balance at once, with no turnover.",
            "Each customer's amounts: the “Cashback / referral” figure on the member page is what they haven't claimed. Everything paid, for everyone, is under Promotion reports › Weekly cashback and Referral commission paid.",
          ],
          careful: [
            "With the credit guard on, a customer can claim cashback or referral earnings only while their credit is under the line (Pussy888 / 918Kiss credit counted); meanwhile the money stays where it is, nothing is lost. If “Claimed cashback” or “Claimed referral earnings” is ticked, claiming puts the customer under a condition.",
            "Cashback and referral withdrawal caps are set in Site settings: a customer who claims withdraws no more than what they claimed × the cap until the condition ends; anything above it is cut at the withdrawal.",
            "A changed rate applies to the payments not yet made: the system uses the rate at the time it pays, not when the customer played.",
            "If the back-office server was down, the payments it missed are made by themselves once it is back. Never add the credit by hand instead: the customer would be paid twice.",
          ],
        },
      ],
    },
    {
      id: "reports",
      title: "Reports",
      pages: [
        {
          id: "all-transactions",
          href: "/reports/all",
          title: "All transactions",
          what: "Every money movement in the system in one place: members' wallets, game transactions (bets, payouts, refunds), the site's bank accounts, and points, newest first, with the balance after each, its reference and the staff member who did it. Use it to check what happened.",
          steps: [
            "Choose the period, then a tab for the kind (All, Member wallets, Game credit, Site bank accounts, Points). Above the list are what came in, what went out and the net of each kind, apart, since the kinds of money don't add together.",
            "Search by member name or phone, reference, note or amount (an amount is found coming in or going out).",
            "Press a reference to see that entry in full, and press “Download CSV” to open it in Excel (needs the permission to export reports).",
          ],
          careful: ["The downloaded file holds member details: never pass it outside the team. Every download is recorded.", "The Member wallets tab shows only to staff with the permission to see finance, as the member wallet movements page does."],
        },
        {
          id: "transactions",
          href: "/transactions",
          title: "Member wallet movements",
          what: "Money in and out of every member's wallets, newest first. Filter by date, kind of entry or wallet, or search by entry number, phone or name. Press a reference to see that entry in full. Above the list are the money in, money out, net and members of everything filtered; press “Download CSV” to open it in Excel (needs the permission to export reports).",
        },
        {
          id: "reports-all",
          href: "/reports/daily",
          title: "All reports",
          what: "The reports sit in five menus: Finance reports (Deposits and withdrawals summary, All transactions, Member wallet movements, Daily profit and loss, Monthly summary, Promo & reward costs, Deposits and withdrawals, Top 100 depositors), Member reports (Credit adjustments and Points adjustments: every member's on one page, searchable by member, staff, reason, reference or credits (put $ in front to search dollars), added or deducted alone; then New members and first deposits, Sign-up sources, First-deposit members, Members who never deposited, Turnover still owed, Top players, Member edit history, Failed member sign-ins), Promotion reports (Promotions and vouchers, Promotions claimed, Coupons used, Cashback and referrals, Referral commission paid, Weekly cashback), Activity reports (the Daily activity summary, then each activity's own records to check: Wheel spins, Daily check-ins, Missions done, Point shop trades, VIP level-ups, Welcome rewards, Point movements, Weekly tournament) and Game reports (Game bets, By game provider, the Pussy888 and 918Kiss reports). Staff activity is under the Staff menu.",
          steps: [
            "Open a report from the menu, then choose the period. The monthly summary opens on “This year”; the turnover still owed is as of now, with no period to choose.",
            "“Deposits and withdrawals summary” opens on today: deposits, withdrawals and their difference; deposits credited automatically or approved by staff; withdrawals via a gateway or paid by hand; the credit staff added and deducted; what waits; and each staff member's work, on one page to close the day or hand over a shift. Under the staff table, “Every item in these totals” lists each deposit and withdrawal at the time the money moved, and each credit added or deducted by hand at the time staff did it, with the note staff wrote (such as the transfer time), to tick off against the bank statement: a line with no match is the difference.",
            "Reading “Deposits and withdrawals”: the status column is a coloured badge, approved green, to check amber, rejected red. Withdrawal and deduction rows are in red (money out). A rejected row, deposit or withdrawal, is muted grey with its amount struck through: no money moved, so skip it when ticking against the bank statement. The CSV has the status words, no colours.",
            "Above the table are the totals of the whole period chosen (every row counted, even when the table shows only the first 2,000): the site's profit, loss and net money in green when above zero, and whatever is a loss or below zero in red. Each table has a totals row at the bottom; a long one repeats it at the top.",
            "The reports that list rows one by one filter further under the period: Deposits and withdrawals shows only “Deposit”, “Withdrawal” or “Added/deducted by hand” (credit staff added or deducted on a member's page) and a status, game bets a game provider and a status, points in and out what was earned, spent or adjusted by staff, and every list has a search (member name or phone; failed sign-ins search what was typed to sign in, or the IP). The totals at the top, the totals row, the row count and the CSV are the filtered list’s, and the file’s summary names the filters. Press “Clear filters” to see everything.",
            "Press “Download CSV” to open it in Excel: the file holds every row of the period (up to 50,000) and ends with the totals row and the same summary as the top of the page, to check against the screen (needs the permission to export reports).",
          ],
          careful: [
            "The Staff activity report also needs the permission to view the Activity log; the member edit history and failed sign-ins need the permission to view members.",
            "Report files hold member details: never pass them outside the team.",
          ],
        },
      ],
    },
    {
      id: "games",
      title: "Games",
      pages: [
        {
          id: "games-amb",
          href: "/games",
          title: "On-site game providers",
          what: "Every game provider on the site: members play with their main balance directly, and every bet and payout arrives through a signed callback. The page shows the connection, the callback URL to set in the game system's back office, every provider, bets by category, play per day, and amounts not fully taken back.",
          steps: [
            "Press “Sync games” to copy the providers and games from the game system (the system also does it daily).",
            "A provider whose game list the game system refuses to send (asked twice) is “Closed automatically”: it leaves the site, with the reason and time in its state column, and reopens by itself once a later sync reads its games. One that only gave no answer keeps its state. Pick the “Sync failed” state to see them all.",
            "Tick providers and press “Turn on selected” or “Turn off selected”, or use each provider's switch, and choose the tab members see it in.",
            "Add logos and icons one by one, or press “Upload several logos” and name each file after the provider's code, such as PGSOFT.png.",
            "Press a provider's “Bet limit” cell to set its limit: live casinos take one of the provider's limit groups; the sports products that support it (such as Sbobet, Saba Sport and Ufabet+) take amounts in credits. Leave it empty for the provider's default.",
          ],
          careful: [
            "Copy the callback URL into the game system's back office (the agent in use). If it is wrong, members can open games but can't bet.",
            "The AMB credit left shows on this page and on the overview. Always set the Telegram alert line: when the credit runs out, members can't play AMB's games. If it says AMB won't give the credit, add the server's IP shown to the agent's IP list in AMB's back office.",
            "A provider turned off disappears for members, but rounds already in play still settle as usual.",
            "A bet limit applies the next time a member opens a game; a game already open keeps its limit. An amount outside what the provider accepts stops members opening that provider's games, so open one of its games after every change.",
          ],
        },
        {
          id: "games-transfer",
          href: "/transfer-games",
          title: "Pussy888 / 918Kiss",
          what: "Games played in their own apps, with credit kept apart from the main wallet. Members open an account and move money in and out themselves on the website. This page shows the connection, the agent credit, member accounts, today's moves, what members see on the website, the app download links, the moves to check, and play per day.",
          steps: [
            "Watch each game's agent credit: members can only move in as much as the agent holds. Top it up in the game's back office before it runs out.",
            "Turn the game on or off for the website, enter the Android and iPhone download links and the “Web play link (every phone)” (the game's page that plays right in the browser: members on every phone see a button to play on the web), then press “Save”. The website updates right away.",
            "Moves to check: the system asks the game again by itself. If one stays stuck, look up its order number in the game's back office and press “Moved” or “Not moved” as it really went, or press “Check with the games now”.",
            "Each member's page has a Pussy888 / 918Kiss box: “Open an account for the member”, “Show password”, “New password”, “Lock account”, or move money for the member with a reason and press “Move money”.",
            "Check a member against the game's own records: in the game's box on the member's page press “Check play” and pick the days (31 at most). “Play” lists every round with its bet, what it won and the credit before and after; “Credit in and out” lists every move the game recorded, matched with the website's money moves by order number.",
            "Set each game's “Alert when the agent credit is below”: the dashboard turns it red and an alert goes to Telegram (when Telegram is set up), as it does for moves the game hasn't confirmed for over 10 minutes",
            "Each game has its own report of money moves and play per day, under Game reports › “Pussy888 report” and “918Kiss report”, with search, filters and download",
          ],
          careful: [
            "Members withdraw from the main wallet only: credit in a game must be moved out first, and a member can't be closed while they still have credit in a game.",
            "Press “Not moved” only when the order isn't in the game's back office: money moved in goes back to the main wallet at once, and a wrong press pays the member twice.",
            "Play counts toward turnover, VIP and cashback only for games whose reports can be read (see each game's card).",
            "“Credit in and out” marks what doesn't match the website: “Not moved by this website” means someone added or took credit outside it (the agent's back office, say); “paid twice” or “never reached the main wallet” means the game made a move the website recorded as failed. Look into each one and correct the balance.",
            "Play and credit moves can only be checked for games whose reports can be read; the game's box says so when a game has none through its API.",
            "With the website switch off, members can't open accounts or move money in, but can still move leftover credit out.",
          ],
        },
        {
          id: "game-api",
          href: "/game-api",
          title: "Game API",
          what: "Public API links for the marketing team: provider and game names, picture links and order, with no sign-in. The page shows both links and the providers that are on, each with a copy button.",
          steps: [
            "Copy the “Game providers” link and send it to the marketing team.",
            "For one provider's games, copy the link in its row, or replace {id} in the link with the provider's id.",
          ],
          careful: [
            "Only providers that are on are listed, and changes made on the On-site game providers page show within a minute.",
            "Pictures you uploaded get a link only when the member site's address is set.",
          ],
        },
      ],
    },
    {
      id: "marketing",
      title: "Promotions & activities (settings)",
      pages: [
        {
          id: "promotions",
          href: "/promotions",
          title: "Promotions & vouchers",
          what: "Create deposit bonus promotions, including ones for certain hours (happy hour), birthdays and deposit streaks, and credit vouchers.",
          steps: [
            "Promotions: set the name, bonus %, maximum bonus, minimum deposit, most deposit, turnover, withdrawal cap, withdraw at most ($), whether it is first deposit only, and whether it can be claimed only once per account. Members pick a promotion when they create a deposit. Put a number of days in the field for members who haven't deposited, to make a welcome-back offer: the member site's home page invites the members who qualify by itself.",
            "A promotion for one deposit only, e.g. deposit $2 get $3: set “Minimum deposit ($)” to 2 and “Most deposit ($)” to 2. Customers take it only with a deposit of exactly $2. On the member site, a customer who types another amount, e.g. $10, and picks it is told at once that it takes exactly $2, and can't create the deposit until they change the amount or take no promotion; the back office can't credit it with another amount either. For a range, set the most above the minimum, e.g. 2 to 5; 0 = no most.",
            "Special conditions: tick “Only at certain hours (happy hour)” and set the times, or choose a “Birthday promotion” (the day, the week or the month), or put days in “Deposit streak”: 7 = deposit 6 days in a row and the 7th takes the bonus.",
            "Vouchers: set the code, the value, how many times it can be used, when it expires, and its withdrawal cap.",
          ],
          careful: [
            "A promotion's turnover is (deposit + bonus) × the multiple. For example, deposit 1,000 with a 500 bonus and 3× turnover: the member must wager 4,500 before withdrawing.",
            "A promotion's withdrawal cap is the deposit × the multiple (a voucher's: its value × the multiple). For example, deposit 100 credits with a 5× cap: at most 500 credits can be withdrawn; anything above is cut when the customer withdraws. 0 = no cap. Applies while the credit guard is on. Or set “Withdraw at most ($)” as a fixed amount, e.g. deposit $2 get $3, withdraw at most $30: a deposit above it takes no promotion (so the customer's own money is never cut), and it can't be set below the minimum deposit. With both set the smaller applies. “First deposit only” lets only customers with no deposit credited yet take it (it can't go with days away or a deposit streak) (the money fields in this form are dollars, not credits).",
            "Bonuses go only to customers whose credit is under the credit guard's line (Pussy888 / 918Kiss credit counted): at the line they can't pick a promotion, and if their credit is at the line when a deposit arrives, the deposit is credited in full without the bonus. A customer who comes from a promotion's button on the member site while their credit is still at the line is asked to confirm first that this deposit gets no bonus.",
            "A birthday promotion is taken once a year, and only with the birthday entered at least 30 days ahead, so nobody types a birthday to claim at once.",
            "Money that arrives at an amount the promotion doesn't take (e.g. a customer transfers $10 themselves for a promotion of exactly $2) is credited in full without the bonus, the reason kept on the deposit. The most deposit can't be saved below the minimum.",
            "A withdrawal cap set as a multiple counts the deposit, not the bonus: deposit $2 get $3 with a 2× cap withdraws at most $4. For $6, set “Withdraw at most ($)” to 6 (with both set, the smaller applies).",
          ],
        },
        {
          id: "activities",
          href: "/activities",
          title: "Point activities",
          what: "Settings for the welcome missions for new members (add a bank account → first deposit → first game, then credit once), the lucky wheel, daily check-in, the point shop, daily missions and VIP levels. Each activity has its own on/off switch and save button. The figures are on Overview › Point activities summary.",
          careful: [
            "Every save asks you to confirm, and is recorded in the Activity log.",
            "Credit won from activities must meet its turnover before it can be withdrawn.",
            "The welcome reward is claimed once per member. Always set a minimum first deposit and a turnover, so nobody signs up several accounts to collect it.",
            "With “VIP levels” on, weekly cashback uses each level's rate instead of the one in Site settings.",
          ],
        },
        {
          id: "tournament-settings",
          href: "/tournament",
          title: "Tournament",
          what: "Set the prize for each place, the minimum weekly wagers to place, and the turnover on prizes. Settling and paying prizes is done on Overview › Tournament summary.",
        },
        { id: "banners", href: "/banners", title: "Home banners", what: "The slides at the top of the member site's home page, in the order of this list." },
        {
          id: "ticker",
          href: "/ticker",
          title: "Ticker",
          what: "The strip that scrolls under the home-page banners. It shows real activity by itself with phone numbers masked, and you can add the team's own announcements.",
        },
        {
          id: "push",
          href: "/push",
          title: "Notify members",
          what: "Messages that pop up on the phones of members who turned notifications on. The system sends them when money comes in, a withdrawal is paid, or a request is turned down, and the team can send news to everyone or to a group: no deposit in a while, signed up but never deposited, near the next VIP level, points enough for the shop, birthday this month, and welcome missions not finished.",
          steps: [
            "Write the Thai heading and message (other languages are optional), choose the page a tap opens, and who it goes to.",
            "Check the phone preview and how many members it reaches, then press “Send notification”. Progress shows in the list below.",
          ],
          careful: ["Send only what's useful to members: those who get too many turn notifications off."],
        },
        {
          id: "campaigns",
          href: "/campaigns",
          title: "Campaign links",
          what: "Links to put in each advert. Clicks are counted, and members who sign up through a link are followed: how many added a bank account, made a first deposit and deposited again, and how much they deposited, per channel (Facebook, TikTok, LINE and more), beside the members who came without one: which adverts bring members who really deposit.",
          steps: [
            "Press “New link”, name the campaign, choose its channel, and type a link code or keep the one suggested.",
            "Press “Copy” and put the link in the advert: one link per advert, so their results can be compared.",
            "Pick the dates at the top to see the members who signed up then; the chart puts the channels with the most first deposits first.",
          ],
          careful: [
            "A visitor who follows a link is remembered for 30 days; after several links, the last one followed counts.",
            "A link's code cannot change once made. To stop one, press “Put away”: the link stops counting, but the members it brought still count for it.",
          ],
        },
        {
          id: "sources",
          href: "/sources",
          title: "Sign-up sources",
          what: "What members pick when they sign up to say where they heard of the site (Facebook, TikTok, a friend…); staff pick it when they sign a customer up. The report on sources members named shows what each brought.",
          steps: [
            "Press “Add source”, name it, and give the names members see in other languages.",
            "Put them in order with the arrows: members see them in this order. Press a member count to list those members.",
            "Turn “Members must pick a source to sign up” on or off as you need.",
          ],
          careful: ["Put away a source you no longer use: the members who picked it still count in the report."],
        },
      ],
    },
    {
      id: "banking",
      title: "Banks & payments",
      pages: [
        {
          id: "banks",
          href: "/banks",
          title: "Site bank accounts",
          what: "The site's accounts staff pay withdrawals from, and the site's balances. Members deposit by zerogatepayKH's KHQR only, so these accounts are never shown to members to transfer to. Balances move by themselves when a withdrawal is recorded as paid. Switch off an account zerogatepayKH pays into and members no longer see that bank when they deposit, until it is switched back on.",
          steps: [
            "Compare the balances with the banking apps regularly.",
            "If a balance needs correcting (a bank fee, or deposits zerogatepayKH took into the ABA / Woori account), press “Adjust” and always give a reason.",
            "Put accounts in order with the arrows on each card.",
          ],
        },
        {
          id: "bank-list",
          href: "/bank-list",
          title: "Banks members can pick",
          what: "The banks members can choose when they add their account, and their order on the site. Members who already added an account keep using it even if that bank is turned off.",
        },
        {
          id: "payments",
          href: "/payments",
          title: "Payment gateways",
          what: "The site's only way to deposit: members scan a KHQR locked to their amount, zerogatepayKH reads the ABA or Woori notice from Telegram, and the credit goes in by itself, no slip. Staff still pay withdrawals themselves.",
          steps: [
            "In zerogatepayKH's console: add the ABA / Woori accounts and pair their Telegram groups until they show as ready to receive, then create an API key (Key ID mk_… and secret) and a webhook secret (whsec_…).",
            "Press “Add payment gateway”, choose zerogatepayKH and enter the Key ID, the secret and the webhook secret (once saved they are never shown again). Live mode only.",
            "Put the callback link (https://wmg8.net/api/payments/abateleg/payin/…) into zerogatepayKH's console as the webhook URL, then press “Test connection”: it shows the shop and the accounts ready to receive.",
            "Switch it on, then try a small deposit from a test member.",
            "In the add or edit form, press “Fetch accounts from zerogatepayKH” to see the shop's ABA and Woori accounts, and tick the ones “Shown to members”: members pick the bank they pay into when they deposit.",
            "For each account, pick the site bank account the money lands in (add the shop's ABA / Woori accounts on Site bank accounts first; with several, pick the right one), then save: that account's balance goes up by itself each time a deposit through it is credited. Whether an account is ready updates by itself every 5 minutes. If that site account is switched off, members don't see this one: the card says “hidden: site account off”.",
          ],
          careful: ["It takes real money as soon as it is on.", "If zerogatepayKH's staff undo a wrong match (payment.unlinked), a deposit already credited must be checked and taken back by hand on the member's page."],
        },
      ],
    },
    {
      id: "system",
      title: "Settings",
      pages: [
        {
          id: "settings",
          href: "/settings",
          title: "Site settings",
          what: "The admin's Telegram members chat with (the site's only contact channel), whether sign-ups are open, minimum and maximum deposits and withdrawals in dollars, the cashback rate, and referral commission.",
          steps: [
            "“Live chat”: paste the <script> code from the chat provider and save. The chat button shows on every page of the member site the next time a customer opens a page. Paste new code any time to change the provider or the key; empty the field and save to turn the chat off.",
            "Credit guard (bottom of the page): tick “Credit guard on”, enter in dollars the line a customer's credit must fall under to be free (1 dollar = 10 credits), and choose which credit puts a customer under a condition: deposit promotion bonuses and coupons, claimed cashback, claimed referral earnings, activities.",
            "While a customer is under a condition, deposits (automatic or approved by staff), VIP bonuses and tournament prizes wait as “Held credit” on their home page, and they top it up themselves once their credit is under the line. While a bonus's turnover is owed they can't start a new deposit, and staff can't add credit until they are free. Claiming cashback or referral earnings, coupons, the wheel, the point shop and the welcome reward wait until they are free.",
            "Deposit promotion bonuses, coupons, cashback and referral earnings go only to customers whose credit is under the line. The cashback and referral card has “Cashback withdrawal cap” and “Referral withdrawal cap” (×): a customer who claims withdraws no more than what they claimed × the cap. 0 = no cap.",
            "Tick “Turnover done also frees the member” to free customers who finish a promotion's or an activity's turnover without waiting for their credit to fall under the line.",
          ],
          careful: [
            "Live chat keeps only the script's https address and the code's data-… settings, and refuses any other code in the tag, so nothing unknown runs on customers' pages. Once it is on, open the member site on a phone and check the chat button doesn't cover the bottom menu.",
            "Freed by falling under the line, the turnover left is cleared. Credit in Pussy888 / 918Kiss counts too; while a game's credit can't be read, the customer stays under the condition.",
            "Once the credit guard is off, customers with held credit can top it up at once; nothing is lost.",
            "A withdrawal cap ends with its condition (credit under the line, the guard switched off, or staff lifting it). With “Turnover done also frees the member” ticked, a condition with a withdrawal cap still lasts until the credit is under the line.",
          ],
        },
        {
          id: "popup",
          href: "/popup",
          title: "Announcement popup",
          what: "A popup members see when they sign in, and each time they open the site while signed in. It holds up to 5 announcements, each a picture, words or both, with a button to the page you choose.",
          steps: [
            "Press “Add announcement” and add a picture (portrait 4:5 works best) or a title and message. Add a link if you want a button, such as /promotions.",
            "Check the preview on the right, then turn on “Show the popup to members”. Turn it off to stop showing everything without deleting announcements.",
          ],
          careful: ["Members can tick “Don't show again today”. When you edit or add an announcement, they see it again even if they ticked it."],
        },
        {
          id: "branding",
          href: "/branding",
          title: "Name, logo and meta",
          what: "The site name, meta text, the text at the foot of the home page that helps with SEO, logo, icon, and the picture shown when a link is shared. Fields left empty keep the system's defaults.",
        },
        {
          id: "theme",
          href: "/theme",
          title: "Colour theme",
          what: "Choose the member site's main theme from 16 that look clearly apart, each with its own colours and moving light (twinkling stars, northern lights, silver ripples, rising lanterns and more). The painted icons and pictures take the theme's colour by themselves, and Christmas and the New Year, each in two looks, show by themselves on their dates; the back office takes the theme's colours too.",
          steps: [
            "Holiday themes (at the top of the page): turn on “Show automatically”, pick the days from and to, press “Choose this look” on the look you want, then press “Save holiday dates”. Set it once and it comes round every year.",
            "Main theme: look at each theme's preview and its light, then press the theme you want and confirm.",
            "The member site follows at once, within about a minute at most; members with the page open see it when they load it again.",
          ],
          careful: [
            "During a holiday the look chosen for it shows instead of the main theme, and the main theme returns by itself when it ends: nothing to switch back.",
            "A holiday's switch, days and look take effect only when you press “Save holiday dates”; until then the page says “Not saved yet”.",
            "Gold, white and skin tones in the pictures stay the same in every theme; the moving light stops by itself for members who reduce motion.",
            "The emoji on the home slides and the pictures you upload (banners, popups, logos) keep their colours. After changing the theme, check they still suit it.",
          ],
        },
        {
          id: "telegram",
          href: "/telegram",
          title: "Telegram alerts",
          what: "Sends messages to the team's Telegram groups: a Pussy888 / 918Kiss agent's credit below the line you set, and money moves the game hasn't confirmed for over 10 minutes.",
          steps: [
            "Make a bot with @BotFather and paste its token into “Bot token”.",
            "Add the bot to your Telegram groups, then enter “Chat ID for deposits” and “Chat ID for alerts” (leave the alerts chat empty to use one group for both).",
            "Turn on “Send messages to Telegram”, press “Save”, then “Send a test” to check the messages arrive.",
          ],
          careful: [
            "The low agent credit line is set per game on the Pussy888 / 918Kiss page.",
            "If messages are stuck in the queue, press “Send the failed ones again”.",
          ],
        },
      ],
    },
    {
      id: "team",
      title: "Staff",
      pages: [
        {
          id: "staff",
          href: "/staff",
          title: "Staff & permissions",
          what: "Add staff, set roles and permissions, suspend accounts, and see who has 2-step sign-in and when they last signed in.",
          steps: [
            "Press “Add staff” and set a username and temporary password. The new staff member must change it on first sign-in.",
            "Give each role only the permissions its work needs.",
          ],
          careful: ["When someone leaves, suspend their account at once."],
        },
        {
          id: "audit",
          href: "/audit",
          title: "Activity log",
          what: "Every staff action that touches money or settings, newest first. Use it to check who did what, and when.",
        },
      ],
    },
    {
      id: "account",
      title: "Your account",
      pages: [
        { id: "profile", href: "/profile", title: "Profile", what: "Your account details, and the picture shown at the top right." },
        {
          id: "security",
          href: "/security",
          title: "Account security",
          what: "Change your password (at least 6 characters, with both letters and numbers) and turn on 2-step sign-in.",
        },
      ],
    },
  ],

  faq: {
    id: "faq",
    title: "Common questions",
    items: [
      {
        q: "A member says they transferred, but the credit hasn't arrived",
        a: "Open Deposits and search by name, phone or deposit number: the row shows its status and what really came in. If it isn't there, ask the member for proof of the payment and look for that amount in zerogatepayKH's console or the ABA / Woori app: the amount must match to the cent.",
      },
      {
        q: "A member withdrew but hasn't received the money",
        a: "Open Withdrawals and search by name, phone or withdrawal number: the row shows its status and how it was paid. If it went through a payment gateway, check the provider's reference; if it was paid by hand, look at the reference number recorded. If the money really didn't go out, tell your supervisor.",
      },
      {
        q: "A member can't withdraw: they are told to wager more first",
        a: "Open the member and look at “Turnover still required”. Turnover comes from bonuses or prizes they took (a promotion counts deposit + bonus). Bets count against it the moment they are placed.",
      },
      {
        q: "A member can't open a game",
        a: "Look at Game providers: the provider must be on and the connection must say the API is connected. A suspended or blocked member is not let into games.",
      },
      {
        q: "Playing doesn't change the balance, or bets are refused",
        a: "The balance changes when the game system calls back the member site. Check that the game system's back office has the callback URL the Game providers page shows, and the same agent's signature key. Don't adjust the member's balance yourself.",
      },
      {
        q: "A member forgot their password",
        a: "Open the member and press “Set password” to set a new site password.",
      },
      {
        q: "I adjusted a balance by mistake",
        a: "Adjust back with the opposite entry and a reason saying which entry it corrects. Every adjustment is recorded.",
      },
      {
        q: "A member asks where to see their deposits, withdrawals, moves and rewards",
        a: "On the member site: Deposit-Withdraw, then the History tab, or their profile picture, then a history. There are four: deposits, withdrawals, game moves (Pussy888 / 918Kiss), and promotions & activities. Members can search by reference or amount, filter by status or time range, and turn pages; tapping an entry shows its details and lets them copy its reference for an admin.",
      },
      {
        q: "A member sends a reference to check",
        a: "Open “Look up a reference”, paste the whole number and press “Search”: you see whose entry it is, the amount and where it stands. Answer the member from that.",
      },
      {
        q: "A member asks when cashback arrives, or why they got none",
        a: "It arrives every Monday at 06:00 for the week just ended (Monday to Sunday), into the cashback wallet, and the member claims it themselves. Unclaimed, it isn't lost: it adds up with the next one. None means they made no net loss that week. Check Promotion reports › Weekly cashback.",
      },
      {
        q: "A member can't claim cashback or referral earnings",
        a: "There must be at least 1 credit. If the member is under a credit guard condition (see their member page), their credit has to fall under the line before they can claim; until then the money stays where it is, nothing is lost.",
      },
      {
        q: "A member asks about credit an admin added or took",
        a: "On the member site: History › Promos & activities, with the By staff filter, shows the credit, the points it earned and the reference (members never see the reason staff typed). If the member sends the reference, search it under Member reports › Credit adjustments.",
      },
      {
        q: "“Deposit (with promotion)” warns that there will be no bonus",
        a: "The customer's credit is still at the credit guard's line (Pussy888 / 918Kiss credit counts), so the promotion can't pay a bonus. To credit the deposit without one, press “Confirm”; if the customer wants the promotion, press “Cancel” and wait until their credit is under the line. Once confirmed, that deposit gets no bonus; the customer can take a promotion with their next deposit once their credit is under the line.",
      },
      {
        q: "The customer's credit is under the line: why is there still turnover?",
        a: "If staff took it off with “Deduct”, it is cleared at once. If they played it away, they are off the condition already, but the figure is cleared at their next credit; until then the member page shows it struck through with a note, and they can deposit as usual. To clear it now, press “Lift condition / top up held credit” and tick “Also clear the turnover left”.",
      },
      {
        q: "How do I make a promotion take one deposit amount only, e.g. deposit $2 get $3?",
        a: "On Promotions and coupons, edit it, set “Minimum deposit ($)” and “Most deposit ($)” to the same amount (2 and 2), and save. Customers depositing any other amount can't choose it. More under Promotions and coupons.",
      },
      {
        q: "In Deposits and withdrawals, what are the grey rows with struck-through amounts?",
        a: "Rejected requests: no money came in or went out, so leave them out when you check against the bank. A withdrawal row in red is money that went out (or is waiting: see its status badge).",
      },
      {
        q: "Why do some items in “Give a promotion late” say forfeited?",
        a: "Since that money came in, the customer played, withdrew, moved credit into a game or had other money recorded, so the balance isn't what it was. By the rule the customer has forfeited the late promotion for it and can take one with their next deposit. Untouched money can be chosen as usual, top-ups made with “Add” included.",
      },
      { q: "I can't see some menus", a: "Your role doesn't have the permission yet. Ask the owner or the person who manages staff." },
    ],
  },
};
