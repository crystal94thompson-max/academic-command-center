import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui';

export default function NotFound() {
  return (
    <>
      <PageHeader title="This page isn’t here" lede="The link may be out of date. Everything you saved is safe." />
      <Link to="/" className="btn btn-primary">
        Back to the dashboard
      </Link>
    </>
  );
}
