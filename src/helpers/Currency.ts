/** the BSA component of a currency (the recipe currency, money in the chat card) */
export function getCurrencyComponent(id: string, quantity: number): Component {
  const configCurrency = beaversSystemInterface.configCurrencies.find(c => c.id === id);
  const component = configCurrency?.component ? configCurrency.component : beaversSystemInterface.componentCreate(
    {
      type: "Currency",
      name: configCurrency?.label,
      img: "icons/commodities/currency/coins-assorted-mix-copper-silver-gold.webp",
    });
  component.quantity = quantity;
  return component;
}
