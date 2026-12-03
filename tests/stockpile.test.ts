import { Stockpile } from '../src/core/Stockpile';

describe('Stockpile', () => {
  it('adds and spends resources', () => {
    const s = new Stockpile({ wood: 50 });
    s.add('wood', 25);
    expect(s.wood).toBe(75);
    expect(s.spend({ wood: 30 })).toBe(true);
    expect(s.wood).toBe(45);
  });

  it('spend is atomic: nothing is deducted if any part is unaffordable', () => {
    const s = new Stockpile({ wood: 100, stone: 5 });
    expect(s.spend({ wood: 50, stone: 10 })).toBe(false);
    expect(s.wood).toBe(100);
    expect(s.stone).toBe(5);
  });

  it('reports the first shortfall', () => {
    const s = new Stockpile({ wood: 100 });
    expect(s.firstShortfall({ wood: 50 })).toBe(null);
    expect(s.firstShortfall({ wood: 50, gold: 1 })).toBe('gold');
  });

  it('rejects negative adds', () => {
    expect(() => new Stockpile().add('wood', -1)).toThrow();
  });
});
