import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PREDICTION_POINTS,
  evaluatePrediction,
  getRunsBand,
} from '../src/modules/predictions/prediction.service.js';

test('getRunsBand maps run totals to exact bands', () => {
  assert.equal(getRunsBand(0), '0-5');
  assert.equal(getRunsBand(5), '0-5');
  assert.equal(getRunsBand(6), '6-10');
  assert.equal(getRunsBand(10), '6-10');
  assert.equal(getRunsBand(11), '11-15');
  assert.equal(getRunsBand(15), '11-15');
  assert.equal(getRunsBand(16), '16+');
  assert.equal(getRunsBand(28), '16+');
});

test('evaluatePrediction scores runs band and wicket predictions accurately', () => {
  const winBand = evaluatePrediction(
    { innings: 1, over_no: 2, prediction_type: 'over_runs_band', predicted_value: '6-10' },
    { overRuns: 9, overWickets: 0 }
  );
  assert.equal(winBand.won, true);
  assert.equal(winBand.points, PREDICTION_POINTS.over_runs_band);

  const loseBand = evaluatePrediction(
    { innings: 1, over_no: 2, prediction_type: 'over_runs_band', predicted_value: '0-5' },
    { overRuns: 9, overWickets: 0 }
  );
  assert.equal(loseBand.won, false);
  assert.equal(loseBand.points, 0);

  const winWicketYes = evaluatePrediction(
    { innings: 1, over_no: 3, prediction_type: 'over_wicket', predicted_value: 'yes' },
    { overRuns: 4, overWickets: 1 }
  );
  assert.equal(winWicketYes.won, true);
  assert.equal(winWicketYes.points, PREDICTION_POINTS.over_wicket_yes);

  const winWicketNo = evaluatePrediction(
    { innings: 1, over_no: 3, prediction_type: 'over_wicket', predicted_value: 'no' },
    { overRuns: 7, overWickets: 0 }
  );
  assert.equal(winWicketNo.won, true);
  assert.equal(winWicketNo.points, PREDICTION_POINTS.over_wicket_no);

  const loseWicketNo = evaluatePrediction(
    { innings: 1, over_no: 3, prediction_type: 'over_wicket', predicted_value: 'no' },
    { overRuns: 7, overWickets: 2 }
  );
  assert.equal(loseWicketNo.won, false);
  assert.equal(loseWicketNo.points, 0);
});
