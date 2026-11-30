export type MockOffer = {
  id: string;
  title: string;
  amount: number;
};

export async function getMockOffers(): Promise<MockOffer[]> {
  return [
    { id: "mock offer", title: "Example offer", amount: 100 },
  ];
}
